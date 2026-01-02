import subprocess
import sys

def install_requirements():
    """Install requirements from a requirements.txt file."""
    try:
        subprocess.check_call([sys.executable, "-m", "pip", "install", "-r", "verify_requirements.txt"])
        print("✅ Dependencies installed successfully!")
    except subprocess.CalledProcessError as e:
        print(f"❌ Failed to install dependencies: {e}")

if __name__ == '__main__':
    install_requirements()
