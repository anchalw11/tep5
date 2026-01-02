import os
import psycopg2
from dotenv import load_dotenv

def verify_postgres_connection():
    """Verify the connection to the PostgreSQL database."""
    try:
        load_dotenv('.env.production')
        database_url = os.environ.get('DATABASE_URL')
        if not database_url:
            print("❌ DATABASE_URL not found in .env.production")
            return

        conn = psycopg2.connect(database_url)
        print("✅ PostgreSQL connection successful!")
        conn.close()
    except Exception as e:
        print(f"❌ PostgreSQL connection failed: {e}")

if __name__ == '__main__':
    verify_postgres_connection()
