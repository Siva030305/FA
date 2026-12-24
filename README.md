# Face Attendance HRMS

A complete HR management system built around face-recognition attendance. Employees check in and out by scanning their face at a kiosk (with GPS geofencing and anti-spoofing checks). On top of attendance it covers leave, payroll with Indian statutory deductions, performance reviews, company policies, documents, daily work reports and more, for four roles: Admin, HR, Manager and Employee.

---

## Contents

1. [Tech stack](#1-tech-stack)
2. [AI models](#2-ai-models)
3. [Project structure](#3-project-structure)
4. [Prerequisites](#4-prerequisites)
5. [First-time setup](#5-first-time-setup)
6. [Running the app](#6-running-the-app)
7. [Configuration reference](#7-configuration-reference)
8. [Roles and features](#8-roles-and-features)
9. [How attendance works](#9-how-attendance-works)
10. [How payroll is calculated](#10-how-payroll-is-calculated)
11. [Database](#11-database)
12. [API overview](#12-api-overview)
13. [Running face models on a GPU](#13-running-face-models-on-a-gpu)
14. [Maintenance scripts](#14-maintenance-scripts)
15. [Troubleshooting](#15-troubleshooting)
16. [Security notes](#16-security-notes)

---

## 1. Tech stack

| Layer | Technology | Purpose |
|---|---|---|
| Frontend | **React 19** + **Vite 8** | Single-page app (admin portal, staff portal, kiosk) |
| UI icons | **lucide-react** | Icon set |
| Styling | Plain CSS (`Frontend/src/index.css`) | Corporate design system, no CSS framework |
| Routing | Hash routing (`#/kiosk`) + role-based screens | No router library |
| Backend | **FastAPI** (Python 3.10) + **Uvicorn** | REST API |
| Validation | **Pydantic v2** | Request/response models |
| Database | **Supabase Postgres** (via PostgREST) | All HR data, SQL functions (RPCs) |
| Auth | **Supabase Auth** | Email/password sign-in, JWT access + refresh tokens |
| File storage | **Supabase Storage** | Face photos, attendance snapshots, documents, policies, logo |
| Face AI | **InsightFace** + **ONNX Runtime** (DirectML GPU or CPU) | Face detection and recognition |
| Image processing | **OpenCV**, **NumPy** | Image decoding, anti-spoofing signals |
| Scheduling | **APScheduler** | Automatic absence marking every 10 minutes |
| Timezones | **pytz** | Company-timezone dates (default Asia/Kolkata) |
| Excel | **openpyxl** | Bulk employee import template and parsing |
| PDF | **fpdf2** | Payslip PDFs |

No LLM or external AI API is used. All face recognition runs **locally** on the server, so no API keys are needed except Supabase.

---

## 2. AI models

Face recognition uses the **InsightFace `antelopev2`** model pack, run through ONNX Runtime. Only two of its five models are loaded:

| File | Model | Role |
|---|---|---|
| `scrfd_10g_bnkps.onnx` | **SCRFD-10GF** face detector | Finds the face and 5 landmarks in the camera frame (detection size 640×640) |
| `glintr100.onnx` | **ArcFace ResNet-100**, trained on Glint360K | Turns the aligned face into a 512-number embedding ("face fingerprint") |
| `1k3d68.onnx`, `2d106det.onnx`, `genderage.onnx` | Landmark / gender-age models | Shipped in the pack but **not loaded** |

- **Location:** `C:\Users\<you>\.insightface\models\antelopev2\` (about 340 MB). InsightFace downloads it automatically on first start. The backend repairs the pack's known "nested folder" packaging quirk by itself.
- **Matching:** cosine distance between the live embedding and the employee's 6 enrolled embeddings, done in Postgres by the `match_face` RPC. A match needs distance ≤ the **face match threshold** (default 0.40; lower is stricter).
- **Anti-spoofing** is not a neural model. It combines six image signals computed with OpenCV/NumPy, each weighted:
  texture sharpness (Laplacian variance, 20%) · moiré patterns from screens (FFT, 20%) · colour gamut (15%) · specular reflections (15%) · local binary pattern texture (15%) · edge density (15%).
  - Liveness < 0.30 → the check-in is rejected.
  - Liveness < 0.50 → check-in is allowed but flagged, and HR/Admin get a "spoofing suspected" alert.
- **Switching packs** (`FACE_MODEL` in `.env`) changes the embedding space. Every stored face must then be re-computed with `scripts/reembed_faces.py` (see [§14](#14-maintenance-scripts)).
- `GET /api/health` shows which model and device (GPU/CPU) are active.

---

## 3. Project structure

```
Face Attendance/
├── README.md                     ← this file
├── Architeture/                  System, enrollment and attendance diagrams (PNG)
├── Backend/
│   ├── main.py                   FastAPI app: routers, CORS, scheduler start-up, /api/health
│   ├── requirements.txt
│   ├── .env                      Secrets (NOT committed)
│   ├── app/
│   │   ├── config.py             Reads .env
│   │   ├── db/supabase_client.py Service-role Supabase client
│   │   ├── routers/              One file per API area (see §12)
│   │   └── services/
│   │       ├── face_service.py       Model loading, GPU selection, detection, embedding, anti-spoofing
│   │       ├── geofence_service.py   Distance from office (haversine)
│   │       ├── scheduler_service.py  Absence check every 10 minutes
│   │       ├── hr_common.py          Company timezone, working days, holidays, paging, notifications
│   │       └── activity_log_service.py
│   ├── migrations/               SQL to run in the Supabase SQL Editor (see §11)
│   ├── scripts/reembed_faces.py  Re-compute stored face embeddings after a model change
│   └── backups/                  Embedding backups made by the script (git-ignored, biometric data)
└── Frontend/
    ├── package.json
    ├── .env                      VITE_API_BASE_URL
    └── src/
        ├── App.jsx               Session handling and role routing
        ├── services/api.js       All API calls, auto token refresh, file downloads
        ├── index.css
        └── components/
            ├── Login.jsx, FounderSignup.jsx, ProfileCompletion.jsx
            ├── OwnerDashboard.jsx     Admin & HR portal
            ├── EmployeeDashboard.jsx  Employee & Manager portal
            ├── AttendanceScanner.jsx  Face kiosk (#/kiosk)
            ├── Sidebar.jsx            Role-based menu
            ├── FaceEnrollmentModal.jsx, LogoCropModal.jsx, DocumentsPanel.jsx,
            │   DailyReportPanel.jsx, LateReportsPanel.jsx, ActivityLogsPanel.jsx, CelebrationsCard.jsx
            └── hr/                    Leave, attendance, corrections, payroll, reviews,
                                       policies, directory, holidays, notifications, admin modals
```

---

## 4. Prerequisites

| Tool | Version used | Notes |
|---|---|---|
| Python | 3.10 | 3.10–3.11 recommended for InsightFace wheels |
| Node.js | 24 (18+ works) | With npm |
| Supabase project | — | URL + service-role key |
| Microsoft C++ Build Tools | — | Only if `pip install insightface` has to compile on Windows |
| Disk space | ~3 GB free on the drive holding your user profile | Models + package caches |
| Webcam | — | On the device used as the kiosk |

---

## 5. First-time setup

### 5.1 Supabase

1. Create a Supabase project and copy the **Project URL** and **service_role key** (Settings → API).
2. Enable the **pgvector** extension (Database → Extensions → `vector`).
3. Run the SQL files in the **SQL Editor**, in this order (each is safe to re-run):
   1. Base schema: tables `profiles`, `attendance`, `face_embeddings` (with `vector(512)`), `leave_requests`, `leave_balances`, `holidays`, `company_settings`, and the `match_face` / `check_founder_exists` functions. **This base script is not in the repository yet.** It was created directly in Supabase for the current project. For a brand-new project, export it from the existing database first (see [§11](#11-database)).
   2. `Backend/migrations/fix_attendance_and_notifications.sql`
   3. `Backend/migrations/create_admin_notifications.sql`
   4. `Backend/migrations/002_hrms_features.sql`
   5. `Backend/migrations/003_hrms_core.sql`
   6. `Backend/migrations/004_fix_pf_wage_ceiling.sql`
4. Storage buckets. The migrations create `company-policies`. Make sure these also exist:
   - `enrolled-faces` (private)
   - `attendance-snapshots` (private)
   - `employee-documents` (private)
   - `company-assets` (**public**, for the logo)

### 5.2 Backend

```powershell
cd "G:\My Projects\Face Attendance\Backend"
python -m venv venv
venv\Scripts\activate
pip install -r requirements.txt
```

Create `Backend/.env`:

```env
SUPABASE_URL=https://<your-project>.supabase.co
SUPABASE_SERVICE_ROLE_KEY=<service-role-key>
FOUNDER_SETUP_CODE=<a secret code needed to create the first Admin account>
PORT=8000
DEBUG=False
# Optional
FACE_MODEL=antelopev2
FACE_DEVICE=auto
```

The first start downloads the face models (~340 MB) into `%USERPROFILE%\.insightface\models\`.

### 5.3 Frontend

```powershell
cd "G:\My Projects\Face Attendance\Frontend"
npm install
```

Create `Frontend/.env`:

```env
VITE_API_BASE_URL=http://localhost:8000/api
```

### 5.4 Create the Admin account

Open the app. On a fresh database it shows **Founder Sign-up**. Enter your details and the `FOUNDER_SETUP_CODE`. That account becomes the Admin. Then:

1. **Settings** → set company name/logo, office location (use **Use My Location** at the office), geofence radius, shift times, work week, and your state's **professional tax slabs**.
2. **Holidays** → add the year's holidays.
3. **Employees** → add staff one by one, or use **Import Excel**. Set each person's role and reporting manager.
4. Click **Register Face** for each employee (6 photos).
5. **Payroll → Salary structures** → set everyone's salary.

---

## 6. Running the app

Open **two terminals**.

**Terminal 1 — backend**

```powershell
cd "G:\My Projects\Face Attendance\Backend"
venv\Scripts\activate
uvicorn main:app --reload
```

Wait for `Application startup complete`. The API runs at **http://localhost:8000**. Interactive API docs are at **http://localhost:8000/docs**, and health/model status at **http://localhost:8000/api/health**.

**Terminal 2 — frontend**

```powershell
cd "G:\My Projects\Face Attendance\Frontend"
npm run dev
```

Open **http://localhost:5173**.

| URL | Screen |
|---|---|
| `http://localhost:5173/` | Sign-in, then the portal for your role |
| `http://localhost:5173/#/kiosk` | Face check-in/check-out kiosk (no sign-in needed) |

**Other commands**

| Command | Where | What it does |
|---|---|---|
| `npm run build` | Frontend | Production build into `Frontend/dist/` |
| `npm run preview` | Frontend | Serve the production build locally |
| `npm run lint` | Frontend | ESLint |
| `uvicorn main:app --host 0.0.0.0 --port 8000` | Backend | Serve on the LAN (e.g. a kiosk tablet on the same Wi-Fi) |

> Camera and GPS access in the browser need **HTTPS** or **localhost**. For a kiosk on another device, serve the frontend over HTTPS.

---

## 7. Configuration reference

### Environment variables

| Variable | File | Default | Meaning |
|---|---|---|---|
| `SUPABASE_URL` | Backend/.env | — | Supabase project URL (required) |
| `SUPABASE_SERVICE_ROLE_KEY` | Backend/.env | — | Service-role key; full database access (required, keep secret) |
| `FOUNDER_SETUP_CODE` | Backend/.env | — | Code needed to create the first Admin and to reset the Admin password |
| `PORT` | Backend/.env | 8000 | API port |
| `DEBUG` | Backend/.env | False | Verbose errors |
| `FACE_MODEL` | Backend/.env | antelopev2 | InsightFace pack name |
| `FACE_DEVICE` | Backend/.env | auto | `auto` = GPU when available, else CPU · `cpu` = always CPU |
| `VITE_API_BASE_URL` | Frontend/.env | http://localhost:8000/api | Where the frontend sends API calls |

### In-app settings (Admin → Settings)

| Setting | Default | Effect |
|---|---|---|
| Office latitude/longitude, radius | — / 100 m | Check-ins outside the radius are allowed but flagged to HR |
| Shift start / end | 09:00 / 18:00 | Lateness is judged against start + grace |
| Grace period | 15 min | Check-in after start + grace = **late** |
| Working days | Mon–Fri | Absence marking, leave day counts, payroll working days |
| Timezone | Asia/Kolkata | Defines "today" and "late" |
| Min. minutes before check-out | 30 | A second scan sooner than this is ignored |
| Face match threshold | 0.40 | Lower = stricter matching (0.20–0.60) |
| Provident Fund + wage ceiling | On, ₹15,000 | 12% of Basic (capped) from employee + 12% employer |
| ESI | On | 0.75% employee + 3.25% employer when monthly gross ≤ ₹21,000 |
| Professional tax slabs | ₹200 if gross ≥ ₹25,000 | **Set for your state**; highest matching slab applies |

---

## 8. Roles and features

| Feature | Admin | HR | Manager | Employee |
|---|:-:|:-:|:-:|:-:|
| Face check-in / check-out (kiosk) | — | ✓ | ✓ | ✓ |
| Own attendance, monthly summary, hours | — | ✓ | ✓ | ✓ |
| Request attendance correction | — | ✓ | ✓ | ✓ |
| Apply / cancel leave (incl. half day) | — | ✓ | ✓ | ✓ |
| Own payslips (PDF) | — | ✓ | ✓ | ✓ |
| Daily work report, documents, directory, holidays, policies | ✓ | ✓ | ✓ | ✓ |
| Read & acknowledge performance reviews | — | ✓ | ✓ | ✓ |
| Approve team leave & corrections | ✓ | ✓ | direct reports | — |
| Team-today view, team daily reports | ✓ | ✓ | direct reports | — |
| Write performance reviews | ✓ | ✓ | direct reports | — |
| Add / edit / import / deactivate employees, enroll faces | ✓ | ✓ (not HR accounts) | — | — |
| Payroll (structures, run, finalize, export) | ✓ | ✓ (not own salary) | — | — |
| Publish policies, holidays, late reports, activity log, security alerts | ✓ | ✓ | — | — |
| Company settings, branding, grant HR role | ✓ | — | — | — |

Other behaviour:
- New accounts must **change their temporary password** at first sign-in, then complete their **profile** (personal, address, Indian bank details/IFSC, PAN, emergency contacts).
- Requests go to the employee's **reporting manager**. Without one, they go to HR/Admin.
- Every user has a **notification bell** (leave decisions, payslips, new policies, reviews). Admin/HR also get **security alerts** (spoofing, out-of-geofence).
- Sessions stay alive through automatic token refresh.

---

## 9. How attendance works

1. **Enrollment.** HR captures 6 photos of the employee. Each becomes a 512-d ArcFace embedding stored in `face_embeddings`.
2. **Kiosk scan.** The browser sends a camera frame + GPS position to `POST /api/attendance/check-in`.
3. The backend:
   1. checks the geofence (outside → allowed but flagged),
   2. detects the face (SCRFD) and runs anti-spoofing,
   3. computes the embedding (ArcFace) and finds the closest enrolled face (`match_face`),
   4. rejects deactivated accounts,
   5. calls the `record_employee_check_in` SQL function.
4. The SQL function decides what the scan means, using **company-timezone** time:
   - first scan of the day → **check-in** (`present`, or `late` after start + grace),
   - a later scan → **check-out** (the last check-out of the day wins) and hours worked,
   - a scan within the minimum gap → ignored ("check-out opens in N minutes").
5. **Absence marking.** Every 10 minutes the scheduler checks whether it is a working day, not a holiday, and past start + grace. If so, it marks everyone without a record as `absent`, or `on_leave` when they have approved leave. Running it again is harmless.
6. **Corrections.** An employee requests corrected times. The approver's decision rewrites that day's record.

---

## 10. How payroll is calculated

For each employee with a salary structure, for the selected month:

- **Working days** = the month's working days minus holidays.
- **LOP (loss of pay) days** = days marked `absent` + approved **unpaid** leave + days before joining / after exit. Half days count 0.5. HR can edit LOP on a draft.
- **Paid days** = working days − LOP. Every earning component is **prorated** by paid days ÷ working days.
- **Gross** = Basic + HRA + Conveyance + Medical + Special + Other allowances (prorated) + Bonus.

| Deduction (from employee) | Rule |
|---|---|
| PF | 12% of earned Basic, capped at the PF wage ceiling (₹15,000 → max ₹1,800) |
| ESI | 0.75% of earned gross, only if full monthly gross ≤ ₹21,000 |
| Professional tax | From the configured state slabs |
| TDS | Monthly amount from the salary structure (editable per month) |
| Other deductions | Entered by HR |

- **Net pay** = Gross − deductions.
- **Employer cost** = Gross + employer PF (12%) + employer ESI (3.25%). Employer shares are **never** deducted from the employee.

**Workflow:** Generate (drafts) → adjust drafts → **Finalize** (employees are notified and can download payslips) → **Mark paid**. Re-generating only recalculates drafts and keeps HR's bonus/TDS/notes. Export to CSV for the bank or accountant.

---

## 11. Database

Main tables in Supabase Postgres:

| Area | Tables |
|---|---|
| People | `profiles` (role, manager_id, joining/exit dates), `employee_details` (personal, bank, PAN) |
| Attendance | `attendance`, `face_embeddings`, `attendance_corrections`, `holidays` |
| Leave | `leave_requests`, `leave_balances` |
| Payroll | `salary_structures`, `payroll_records` |
| Performance & policy | `performance_reviews`, `policies`, `policy_acknowledgements` |
| Records | `daily_reports`, `employee_documents`, `activity_logs` |
| Notifications | `user_notifications`, `admin_notifications` |
| Settings | `company_settings` (single row) |

Key SQL functions (RPCs): `match_face`, `record_employee_check_in`, `mark_morning_absentees`, `check_founder_exists`, `get_late_attendance_summary`, `get_upcoming_celebrations`.

- The backend uses the **service-role key**, which bypasses Row Level Security. Every permission check therefore happens in the FastAPI routers. RLS stays enabled so the public anon key cannot read HR data.
- **Missing base schema:** the original `CREATE TABLE` script for the core tables listed in [§5.1](#51-supabase) is not in the repo. To rebuild on a new project, dump it with `supabase db dump --schema public` (Supabase CLI) or `pg_dump --schema-only`, and save it as `Backend/migrations/001_base_schema.sql`.

---

## 12. API overview

Full interactive documentation: **http://localhost:8000/docs**.

| Prefix | Router file | Covers |
|---|---|---|
| `/api/auth` | auth.py | Founder sign-up, login, refresh, me, change password, password resets |
| `/api/employees` | employees.py | CRUD, directory, managers, my-team, Excel import/template, deactivate |
| `/api/enrollment` | enrollment.py | Register 6 face images |
| `/api/attendance` | attendance.py | Kiosk check-in/out, today, history, monthly summary, manual absence run |
| `/api/corrections` | corrections.py | Correction requests and approvals |
| `/api/leaves` | leaves.py | Balances, apply, review, cancel, quota adjustment |
| `/api/payroll` | payroll.py | Structures, preview, generate, edit, finalize, paid, export, payslip PDF |
| `/api/reviews` | reviews.py | Performance reviews |
| `/api/policies` | policies.py | Publish, download, acknowledge, reports, reminders |
| `/api/settings` | settings.py | Company settings, logo, holidays |
| `/api/me/notifications` | user_notifications.py | Each user's notifications |
| `/api/notifications` | notifications.py | Admin/HR security alerts |
| `/api/reports` | reports.py | Late-attendance analytics, celebrations |
| `/api/daily-reports` | daily_reports.py | Daily work reports, missing reports |
| `/api/documents` | documents.py | Employee document vault |
| `/api/activity-logs` | activity_logs.py | Audit trail |
| `/api/health` | main.py | Status + face engine details |

---

## 13. Running face models on a GPU

The default `onnxruntime` package runs on the CPU. Only **one** ONNX Runtime build may be installed at a time.

```powershell
# Windows, any DirectX 12 GPU (Intel / AMD / NVIDIA) — currently used
pip uninstall -y onnxruntime
pip install onnxruntime-directml==1.23.0

# NVIDIA + CUDA 12 (≈3 GB download)
pip uninstall -y onnxruntime
pip install "onnxruntime-gpu[cuda,cudnn]"
```

Restart the backend and check `GET /api/health` → `face_engine.device`. Set `FACE_DEVICE=cpu` in `.env` to force CPU. Re-running `pip install -r requirements.txt` brings the CPU build back (InsightFace depends on it), so redo the swap afterwards. `pip check` warning that insightface wants `onnxruntime` is expected and harmless.

---

## 14. Maintenance scripts

**Re-compute face embeddings** (after changing `FACE_MODEL`, or if matching quality drops after a model repair):

```powershell
cd Backend
venv\Scripts\activate
python scripts\reembed_faces.py --dry-run   # report only
python scripts\reembed_faces.py             # backs up to Backend\backups\, then updates
```

It downloads each employee's enrolled photos from Storage, computes all new embeddings first, writes a backup, then updates rows in place.

---

## 15. Troubleshooting

| Problem | Fix |
|---|---|
| Can't sign in / "Failed to fetch" | Backend not running or stuck. Check that http://localhost:8000/api/health responds. If uvicorn is running but nothing answers, stop it (Ctrl+C) and start it again. |
| New feature returns 404 "Not Found" | Backend is running old code. Restart uvicorn. |
| Errors mentioning a missing column/table | A migration hasn't been run. Run the files in [§5.1](#51-supabase) in order. |
| Face engine "unavailable" (503) | Model failed to load. Read `/api/health` → `face_engine.warning`. Delete `%USERPROFILE%\.insightface\models\antelopev2` and `antelopev2.zip`, then restart to re-download. |
| "Face not recognized" for an enrolled person | Re-enroll in good light, or raise the threshold slightly (e.g. 0.40 → 0.45). |
| Wrong person matched | Lower the threshold (e.g. 0.40 → 0.35). |
| Everyone marked late / wrong date | Check **Settings → Timezone** and shift start time. |
| Blank page: "does not provide an export named default" | Stale Vite cache. Stop `npm run dev`, delete `Frontend/node_modules/.vite`, start again. |
| Camera or GPS blocked | Use `localhost` or HTTPS, and allow the browser permissions. |
| Random crashes, "No space left on device" | The C: drive is full. Clear `npm cache clean --force` and `pip cache purge`. Models need ~1.5 GB in your user folder. |

---

## 16. Security notes

- **Never commit** `Backend/.env`. The service-role key gives full database access.
- `Backend/backups/` holds face embeddings (biometric data) and is git-ignored. Delete old backups you no longer need.
- Face photos, documents, policies and snapshots are in **private** buckets, served through 5-minute signed URLs. Only the logo bucket is public.
- CORS currently accepts any origin (`allow_origin_regex`). Restrict it to your real frontend domain before deploying.
- Admin password reset requires the `FOUNDER_SETUP_CODE`. Keep it secret.
