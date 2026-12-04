import React, { useState, useEffect } from 'react';
import { api } from '../services/api';
import CompanyLogo from './CompanyLogo';
import {
  User, Phone, MapPin, Landmark, Users as UsersIcon, LifeBuoy,
  ChevronLeft, ChevronRight, CheckCircle2, AlertCircle, Loader2, LogOut,
} from 'lucide-react';

const STEPS = [
  { id: 'personal', label: 'Personal', icon: User },
  { id: 'contact', label: 'Contact', icon: Phone },
  { id: 'address', label: 'Address', icon: MapPin },
  { id: 'bank', label: 'Bank & Tax', icon: Landmark },
  { id: 'family', label: 'Family', icon: UsersIcon },
  { id: 'emergency', label: 'Emergency', icon: LifeBuoy },
];

const INDIAN_STATES = [
  'Andhra Pradesh', 'Arunachal Pradesh', 'Assam', 'Bihar', 'Chhattisgarh', 'Goa',
  'Gujarat', 'Haryana', 'Himachal Pradesh', 'Jharkhand', 'Karnataka', 'Kerala',
  'Madhya Pradesh', 'Maharashtra', 'Manipur', 'Meghalaya', 'Mizoram', 'Nagaland',
  'Odisha', 'Punjab', 'Rajasthan', 'Sikkim', 'Tamil Nadu', 'Telangana', 'Tripura',
  'Uttar Pradesh', 'Uttarakhand', 'West Bengal', 'Delhi', 'Jammu and Kashmir',
  'Ladakh', 'Puducherry', 'Chandigarh', 'Andaman and Nicobar Islands',
  'Dadra and Nagar Haveli and Daman and Diu', 'Lakshadweep',
];

const BLOOD_GROUPS = ['A+', 'A-', 'B+', 'B-', 'O+', 'O-', 'AB+', 'AB-'];
const RELATIONS = ['Father', 'Mother', 'Spouse', 'Sibling', 'Son', 'Daughter', 'Friend', 'Guardian', 'Other'];

const EMPTY = {
  full_name: '', phone: '', date_of_birth: '', date_of_joining: '',
  gender: '', marital_status: '', blood_group: '', nationality: 'Indian',
  personal_email: '', alternate_phone: '',
  address_line1: '', address_line2: '', city: '', state: '', pincode: '', country: 'India',
  same_as_current: false,
  permanent_address_line1: '', permanent_address_line2: '',
  permanent_city: '', permanent_state: '', permanent_pincode: '',
  account_holder_name: '', bank_account_number: '', bank_ifsc_code: '',
  bank_name: '', bank_branch: '', pan_number: '', upi_id: '',
  father_name: '', mother_name: '', spouse_name: '',
  emergency_contact_name: '', emergency_contact_relation: '', emergency_contact_phone: '',
  emergency_contact_name_2: '', emergency_contact_relation_2: '', emergency_contact_phone_2: '',
};

const IFSC_RE = /^[A-Z]{4}0[A-Z0-9]{6}$/;
const PAN_RE = /^[A-Z]{5}[0-9]{4}[A-Z]$/;

// Field lives at module scope and reads state through context: an inline component
// would get a fresh identity each render, remounting the input and losing focus
// on every keystroke.
const FormCtx = React.createContext({ form: {}, errors: {}, setField: () => {} });

function Field({ label, field, type = 'text', placeholder, required, children, hint,
                 maxLength, transform }) {
  const { form, errors, setField } = React.useContext(FormCtx);
  const error = errors[field];
  return (
    <div className="form-group">
      <label className="form-label">
        {label} {required && <span style={{ color: 'var(--red)' }}>*</span>}
      </label>
      {children || (
        <input
          type={type}
          className="form-input"
          placeholder={placeholder}
          value={form[field] || ''}
          maxLength={maxLength}
          onChange={(e) => setField(field, transform ? transform(e.target.value) : e.target.value)}
          style={error ? { borderColor: 'var(--red)' } : undefined}
        />
      )}
      {hint && !error && <p className="form-hint">{hint}</p>}
      {error && <p className="form-hint" style={{ color: 'var(--red)' }}>{error}</p>}
    </div>
  );
}

const row = (cols = 2) => ({ display: 'grid', gridTemplateColumns: `repeat(${cols}, 1fr)`, gap: 12 });

export default function ProfileCompletion({ user, companyName, logoUrl, onComplete, onLogout }) {
  const [step, setStep] = useState(0);
  const [form, setForm] = useState({ ...EMPTY, full_name: user?.full_name || '', phone: user?.phone || '' });
  const [errors, setErrors] = useState({});
  const [saving, setSaving] = useState(false);
  const [serverError, setServerError] = useState('');

  // Pre-fill from any previously saved details so this doubles as an edit form.
  useEffect(() => {
    (async () => {
      try {
        const res = await api.getMyProfile();
        const p = res.profile || {};
        const d = res.details || {};
        setForm((prev) => ({
          ...prev,
          ...Object.fromEntries(Object.entries(d).filter(([, v]) => v !== null && v !== undefined)),
          full_name: p.full_name || prev.full_name,
          phone: p.phone || prev.phone,
          date_of_birth: p.date_of_birth || '',
          date_of_joining: p.date_of_joining || '',
        }));
      } catch {
        // No saved details yet — start from a blank form.
      }
    })();
  }, []);

  const set = (field) => (e) => {
    const value = e.target.type === 'checkbox' ? e.target.checked : e.target.value;
    setForm((prev) => ({ ...prev, [field]: value }));
    setErrors((prev) => ({ ...prev, [field]: undefined }));
  };

  const validateStep = (index) => {
    const e = {};
    const req = (field, label) => {
      if (!String(form[field] || '').trim()) e[field] = `${label} is required`;
    };

    if (index === 0) {
      req('full_name', 'Full name');
      req('date_of_birth', 'Date of birth');
      req('gender', 'Gender');
      if (form.date_of_birth) {
        const age = (Date.now() - new Date(form.date_of_birth)) / (365.25 * 24 * 3600 * 1000);
        if (age < 15) e.date_of_birth = 'Employee must be at least 15 years old';
        if (age > 100) e.date_of_birth = 'Please enter a valid date of birth';
      }
    }

    if (index === 1) {
      req('phone', 'Phone number');
      if (form.phone && !/^[+\d][\d\s-]{9,15}$/.test(form.phone.trim())) {
        e.phone = 'Enter a valid phone number';
      }
      if (form.personal_email && !/^\S+@\S+\.\S+$/.test(form.personal_email)) {
        e.personal_email = 'Enter a valid email address';
      }
    }

    if (index === 2) {
      req('address_line1', 'Address line 1');
      req('city', 'City');
      req('state', 'State');
      req('pincode', 'Pincode');
      if (form.pincode && !/^\d{6}$/.test(form.pincode.trim())) e.pincode = 'Pincode must be 6 digits';
      if (!form.same_as_current) {
        req('permanent_address_line1', 'Permanent address line 1');
        req('permanent_city', 'Permanent city');
        req('permanent_state', 'Permanent state');
        req('permanent_pincode', 'Permanent pincode');
        if (form.permanent_pincode && !/^\d{6}$/.test(form.permanent_pincode.trim())) {
          e.permanent_pincode = 'Pincode must be 6 digits';
        }
      }
    }

    if (index === 3) {
      req('account_holder_name', 'Account holder name');
      req('bank_account_number', 'Account number');
      req('bank_ifsc_code', 'IFSC code');
      req('bank_name', 'Bank name');
      req('pan_number', 'PAN number');
      if (form.bank_account_number && !/^\d{9,18}$/.test(form.bank_account_number.replace(/\s/g, ''))) {
        e.bank_account_number = 'Account number must be 9 to 18 digits';
      }
      if (form.bank_ifsc_code && !IFSC_RE.test(form.bank_ifsc_code.toUpperCase())) {
        e.bank_ifsc_code = 'Invalid IFSC. Format: ABCD0123456';
      }
      if (form.pan_number && !PAN_RE.test(form.pan_number.toUpperCase())) {
        e.pan_number = 'Invalid PAN. Format: ABCDE1234F';
      }
    }

    if (index === 4) {
      req('father_name', "Father's name");
      req('mother_name', "Mother's name");
    }

    if (index === 5) {
      req('emergency_contact_name', 'Emergency contact name');
      req('emergency_contact_relation', 'Relationship');
      req('emergency_contact_phone', 'Emergency contact phone');
      if (form.emergency_contact_phone && !/^[+\d][\d\s-]{9,15}$/.test(form.emergency_contact_phone.trim())) {
        e.emergency_contact_phone = 'Enter a valid phone number';
      }
    }

    setErrors(e);
    return Object.keys(e).length === 0;
  };

  const next = () => {
    if (validateStep(step)) setStep((s) => Math.min(s + 1, STEPS.length - 1));
  };
  const back = () => setStep((s) => Math.max(s - 1, 0));

  const handleSubmit = async () => {
    // Re-validate every step so a skipped field can't slip through.
    for (let i = 0; i < STEPS.length; i++) {
      if (!validateStep(i)) {
        setStep(i);
        return;
      }
    }

    setSaving(true);
    setServerError('');
    try {
      const payload = {
        ...form,
        bank_ifsc_code: form.bank_ifsc_code.toUpperCase().trim(),
        pan_number: form.pan_number.toUpperCase().trim(),
        bank_account_number: form.bank_account_number.replace(/\s/g, ''),
        date_of_joining: form.date_of_joining || null,
      };
      Object.keys(payload).forEach((k) => {
        if (payload[k] === '') payload[k] = null;
      });
      payload.full_name = form.full_name;
      payload.phone = form.phone;
      payload.date_of_birth = form.date_of_birth;
      payload.same_as_current = !!form.same_as_current;

      await api.completeProfile(payload);
      onComplete();
    } catch (err) {
      setServerError(err.message || 'Could not save your profile. Please try again.');
    } finally {
      setSaving(false);
    }
  };

  const setField = (field, value) => {
    setForm((prev) => ({ ...prev, [field]: value }));
    setErrors((prev) => ({ ...prev, [field]: undefined }));
  };

  return (
   <FormCtx.Provider value={{ form, errors, setField }}>
    <div style={{ minHeight: '100vh', background: '#f1f5f9', padding: '24px 16px' }}>
      <div style={{ maxWidth: 820, margin: '0 auto' }}>
        {/* Header */}
        <div style={{ display: 'flex', alignItems: 'center', gap: 12, marginBottom: 20 }}>
          <CompanyLogo logoUrl={logoUrl} size={20} />
          <div style={{ flex: 1 }}>
            <div style={{ fontSize: '1.0625rem', fontWeight: 800, color: 'var(--fg)' }}>
              {companyName || 'HRMS'}
            </div>
            <div style={{ fontSize: '0.75rem', color: 'var(--fg-3)' }}>Employee onboarding</div>
          </div>
          <button onClick={onLogout} className="btn btn-ghost btn-sm" title="Sign out">
            <LogOut size={14} /> <span>Sign out</span>
          </button>
        </div>

        <div className="section-card">
          <div className="section-card-header" style={{ flexDirection: 'column', alignItems: 'flex-start', gap: 4 }}>
            <h3 className="section-card-title">Complete your profile</h3>
            <p className="section-card-desc">
              Welcome, {user?.full_name || 'there'}. Please fill in your details before using the portal.
              This is a one-time setup.
            </p>
          </div>

          {/* Step indicator */}
          <div style={{ display: 'flex', gap: 6, marginBottom: 24, flexWrap: 'wrap' }}>
            {STEPS.map((s, i) => {
              const Icon = s.icon;
              const done = i < step;
              const active = i === step;
              return (
                <button
                  key={s.id}
                  type="button"
                  onClick={() => i <= step && setStep(i)}
                  style={{
                    flex: '1 1 110px', display: 'flex', alignItems: 'center', gap: 6,
                    padding: '8px 10px', borderRadius: 8, fontSize: '0.75rem', fontWeight: 600,
                    cursor: i <= step ? 'pointer' : 'default',
                    border: `1px solid ${active ? 'var(--blue)' : 'var(--border)'}`,
                    background: active ? 'var(--blue-light)' : done ? 'var(--green-light)' : 'var(--surface)',
                    color: active ? 'var(--blue)' : done ? 'var(--green)' : 'var(--fg-3)',
                  }}
                >
                  {done ? <CheckCircle2 size={14} /> : <Icon size={14} />}
                  <span style={{ whiteSpace: 'nowrap' }}>{s.label}</span>
                </button>
              );
            })}
          </div>

          {serverError && (
            <div className="alert alert-error" style={{ marginBottom: 16 }}>
              <AlertCircle size={16} /> <span>{serverError}</span>
            </div>
          )}

          {/* STEP 0 — Personal */}
          {step === 0 && (
            <div>
              <Field label="Full Name" field="full_name" required placeholder="As per your official records" />
              <div style={row(2)}>
                <Field label="Date of Birth" field="date_of_birth" type="date" required />
                <Field label="Date of Joining" field="date_of_joining" type="date"
                  hint="Leave blank if you're unsure — HR can set it." />
              </div>
              <div style={row(3)}>
                <Field label="Gender" field="gender" required>
                  <select className="form-input" value={form.gender} onChange={set('gender')}
                    style={errors.gender ? { borderColor: 'var(--red)' } : undefined}>
                    <option value="">Select</option>
                    <option>Male</option>
                    <option>Female</option>
                    <option>Other</option>
                    <option>Prefer not to say</option>
                  </select>
                </Field>
                <Field label="Marital Status" field="marital_status">
                  <select className="form-input" value={form.marital_status} onChange={set('marital_status')}>
                    <option value="">Select</option>
                    <option>Single</option>
                    <option>Married</option>
                    <option>Divorced</option>
                    <option>Widowed</option>
                  </select>
                </Field>
                <Field label="Blood Group" field="blood_group">
                  <select className="form-input" value={form.blood_group} onChange={set('blood_group')}>
                    <option value="">Select</option>
                    {BLOOD_GROUPS.map((b) => <option key={b}>{b}</option>)}
                  </select>
                </Field>
              </div>
              <Field label="Nationality" field="nationality" />
            </div>
          )}

          {/* STEP 1 — Contact */}
          {step === 1 && (
            <div>
              <div style={row(2)}>
                <Field label="Mobile Number" field="phone" type="tel" required placeholder="10-digit mobile number" />
                <Field label="Alternate Number" field="alternate_phone" type="tel" placeholder="Optional" />
              </div>
              <Field label="Personal Email" field="personal_email" type="email"
                placeholder="your.name@gmail.com"
                hint={`Your work email is ${user?.email || 'on file'}. This is for personal correspondence.`} />
            </div>
          )}

          {/* STEP 2 — Address */}
          {step === 2 && (
            <div>
              <h4 style={{ fontSize: '0.875rem', fontWeight: 700, color: 'var(--fg)', marginBottom: 12 }}>
                Current Address
              </h4>
              <Field label="Address Line 1" field="address_line1" required placeholder="House / flat no., street" />
              <Field label="Address Line 2" field="address_line2" placeholder="Area, landmark (optional)" />
              <div style={row(3)}>
                <Field label="City" field="city" required />
                <Field label="State" field="state" required>
                  <select className="form-input" value={form.state} onChange={set('state')}
                    style={errors.state ? { borderColor: 'var(--red)' } : undefined}>
                    <option value="">Select state</option>
                    {INDIAN_STATES.map((s) => <option key={s}>{s}</option>)}
                  </select>
                </Field>
                <Field label="Pincode" field="pincode" required maxLength={6}
                  transform={(v) => v.replace(/\D/g, '')} placeholder="560001" />
              </div>

              <label style={{ display: 'flex', alignItems: 'center', gap: 8, margin: '8px 0 16px', cursor: 'pointer', fontSize: '0.875rem', color: 'var(--fg-2)' }}>
                <input type="checkbox" checked={!!form.same_as_current} onChange={set('same_as_current')} />
                <span>Permanent address is the same as my current address</span>
              </label>

              {!form.same_as_current && (
                <>
                  <h4 style={{ fontSize: '0.875rem', fontWeight: 700, color: 'var(--fg)', marginBottom: 12 }}>
                    Permanent Address
                  </h4>
                  <Field label="Address Line 1" field="permanent_address_line1" required />
                  <Field label="Address Line 2" field="permanent_address_line2" />
                  <div style={row(3)}>
                    <Field label="City" field="permanent_city" required />
                    <Field label="State" field="permanent_state" required>
                      <select className="form-input" value={form.permanent_state} onChange={set('permanent_state')}
                        style={errors.permanent_state ? { borderColor: 'var(--red)' } : undefined}>
                        <option value="">Select state</option>
                        {INDIAN_STATES.map((s) => <option key={s}>{s}</option>)}
                      </select>
                    </Field>
                    <Field label="Pincode" field="permanent_pincode" required maxLength={6}
                      transform={(v) => v.replace(/\D/g, '')} />
                  </div>
                </>
              )}
            </div>
          )}

          {/* STEP 3 — Bank & Tax */}
          {step === 3 && (
            <div>
              <div className="alert alert-info" style={{ marginBottom: 18 }}>
                <Landmark size={16} />
                <span>These details are used for salary payments. Please double-check them carefully.</span>
              </div>
              <Field label="Account Holder Name" field="account_holder_name" required
                placeholder="Exactly as printed on your passbook" />
              <div style={row(2)}>
                <Field label="Account Number" field="bank_account_number" required maxLength={18}
                  transform={(v) => v.replace(/\D/g, '')} placeholder="9 to 18 digits" />
                <Field label="IFSC Code" field="bank_ifsc_code" required maxLength={11}
                  transform={(v) => v.toUpperCase().replace(/[^A-Z0-9]/g, '')} placeholder="ABCD0123456" />
              </div>
              <div style={row(2)}>
                <Field label="Bank Name" field="bank_name" required placeholder="e.g. State Bank of India" />
                <Field label="Branch" field="bank_branch" placeholder="e.g. Koramangala" />
              </div>
              <div style={row(2)}>
                <Field label="PAN Number" field="pan_number" required maxLength={10}
                  transform={(v) => v.toUpperCase().replace(/[^A-Z0-9]/g, '')} placeholder="ABCDE1234F" />
                <Field label="UPI ID" field="upi_id" placeholder="yourname@upi (optional)" />
              </div>
            </div>
          )}

          {/* STEP 4 — Family */}
          {step === 4 && (
            <div>
              <div style={row(2)}>
                <Field label="Father's Name" field="father_name" required />
                <Field label="Mother's Name" field="mother_name" required />
              </div>
              <Field label="Spouse's Name" field="spouse_name"
                placeholder="Leave blank if not applicable" />
            </div>
          )}

          {/* STEP 5 — Emergency */}
          {step === 5 && (
            <div>
              <h4 style={{ fontSize: '0.875rem', fontWeight: 700, color: 'var(--fg)', marginBottom: 12 }}>
                Primary Emergency Contact
              </h4>
              <div style={row(3)}>
                <Field label="Name" field="emergency_contact_name" required />
                <Field label="Relationship" field="emergency_contact_relation" required>
                  <select className="form-input" value={form.emergency_contact_relation}
                    onChange={set('emergency_contact_relation')}
                    style={errors.emergency_contact_relation ? { borderColor: 'var(--red)' } : undefined}>
                    <option value="">Select</option>
                    {RELATIONS.map((r) => <option key={r}>{r}</option>)}
                  </select>
                </Field>
                <Field label="Phone" field="emergency_contact_phone" type="tel" required />
              </div>

              <h4 style={{ fontSize: '0.875rem', fontWeight: 700, color: 'var(--fg)', margin: '16px 0 12px' }}>
                Secondary Contact <span style={{ fontWeight: 400, color: 'var(--fg-4)' }}>(optional)</span>
              </h4>
              <div style={row(3)}>
                <Field label="Name" field="emergency_contact_name_2" />
                <Field label="Relationship" field="emergency_contact_relation_2">
                  <select className="form-input" value={form.emergency_contact_relation_2}
                    onChange={set('emergency_contact_relation_2')}>
                    <option value="">Select</option>
                    {RELATIONS.map((r) => <option key={r}>{r}</option>)}
                  </select>
                </Field>
                <Field label="Phone" field="emergency_contact_phone_2" type="tel" />
              </div>
            </div>
          )}

          {/* Navigation */}
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, marginTop: 24, paddingTop: 20, borderTop: '1px solid var(--border)' }}>
            <button type="button" onClick={back} className="btn btn-secondary" disabled={step === 0}>
              <ChevronLeft size={16} /> <span>Back</span>
            </button>
            <span style={{ fontSize: '0.75rem', color: 'var(--fg-4)' }}>
              Step {step + 1} of {STEPS.length}
            </span>
            {step < STEPS.length - 1 ? (
              <button type="button" onClick={next} className="btn btn-primary">
                <span>Continue</span> <ChevronRight size={16} />
              </button>
            ) : (
              <button type="button" onClick={handleSubmit} className="btn btn-primary" disabled={saving}>
                {saving ? <Loader2 size={16} className="spin" /> : <CheckCircle2 size={16} />}
                <span>{saving ? 'Saving...' : 'Submit Profile'}</span>
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
   </FormCtx.Provider>
  );
}
