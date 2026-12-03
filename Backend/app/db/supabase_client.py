from supabase import create_client, Client
from app.config import settings

def get_supabase_client() -> Client:
    """
    Returns a clean Supabase client instance guaranteed to have
    the Service Role Key for both REST queries and admin auth calls.
    """
    if not settings.SUPABASE_URL or not settings.SUPABASE_SERVICE_ROLE_KEY:
        raise ValueError("SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY must be configured in .env")
    
    client = create_client(settings.SUPABASE_URL, settings.SUPABASE_SERVICE_ROLE_KEY)
    
    # Ensure service role bearer token is strictly enforced on admin auth
    service_auth = f"Bearer {settings.SUPABASE_SERVICE_ROLE_KEY}"
    client.auth._headers["Authorization"] = service_auth
    client.auth.admin._headers["Authorization"] = service_auth
    
    return client

def get_admin_supabase_client() -> Client:
    """Explicit alias for administrative actions like user creation/deletion."""
    return get_supabase_client()
