import subprocess
import os

PORT = os.environ.get("PORT", "8080")

command = [
    "gunicorn",
    "--bind",
    f"0.0.0.0:{PORT}",
    "--workers",
    "4",
    "--log-level",
    "info",
    "wsgi_production:application",
]

subprocess.run(command)
