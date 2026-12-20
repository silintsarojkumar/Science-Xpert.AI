"""CLI setup command to create or update the initial administrator account securely.

Usage:
    python -m app.scripts.create_admin
"""
import getpass
import sys

from app.config.settings import settings
from app.core.database import SessionLocal
from app.core.seed import init_db_and_seed
from app.models.models import AdminAccount
from app.security.auth import hash_password, validate_password_strength


def main() -> int:
    db = SessionLocal()
    try:
        init_db_and_seed(db)
        email = settings.INITIAL_ADMIN_EMAIL or input("Admin email: ").strip().lower()
        name = settings.INITIAL_ADMIN_NAME or input("Admin full name [System Administrator]: ").strip() or "System Administrator"
        password = settings.INITIAL_ADMIN_PASSWORD or getpass.getpass("Admin password: ")
        if not email or "@" not in email:
            print("Error: Valid email address is required.")
            return 1
        err = validate_password_strength(password)
        if err:
            print(f"Error: {err}")
            return 1
        existing = db.query(AdminAccount).filter(AdminAccount.email == email.lower()).first()
        if existing:
            existing.full_name = name
            existing.password_hash = hash_password(password)
            existing.is_active = True
            db.commit()
            print(f"Updated administrator account: {email.lower()}")
        else:
            db.add(
                AdminAccount(
                    full_name=name,
                    email=email.lower(),
                    password_hash=hash_password(password),
                    is_active=True,
                )
            )
            db.commit()
            print(f"Created administrator account: {email.lower()}")
        return 0
    finally:
        db.close()


if __name__ == "__main__":
    sys.exit(main())
