import os
from supabase import create_client, Client

# Get Supabase credentials from environment variables
url: str = os.environ.get("NEXT_PUBLIC_SUPABASE_URL")
key: str = os.environ.get("NEXT_PUBLIC_SUPABASE_PUBLISHABLE_DEFAULT_KEY")

# Create a Supabase client
supabase: Client = create_client(url, key)
