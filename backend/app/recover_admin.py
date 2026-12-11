"""Local operator only: stop API, authenticate to OS/database, then reset administrator."""

import getpass, secrets, sys
from sqlalchemy import select, delete
from argon2 import PasswordHasher
from .db import Session, User, Token, Event, init


def main():
    if len(sys.argv) != 2:
        raise SystemExit("Usage: python -m app.recover_admin admin-email")
    init()
    ph = PasswordHasher()
    with Session() as s:
        u = s.scalar(
            select(User).where(
                User.email == sys.argv[1].strip().lower(), User.role == "administrator"
            )
        )
        if not u:
            raise SystemExit("Administrator account not found")
        p = getpass.getpass("New password (minimum 12 characters): ")
        if len(p) < 12 or len(p) > 128 or p != getpass.getpass("Confirm password: "):
            raise SystemExit("Invalid or mismatched password")
        if input("Type RESET to revoke administrator sessions: ") != "RESET":
            raise SystemExit("Cancelled")
        code = secrets.token_urlsafe(32)
        u.password = ph.hash(p)
        u.recovery = ph.hash(code)
        s.execute(delete(Token).where(Token.user_id == u.id))
        s.add(
            Event(
                actor="Local operator",
                action="admin_recovery",
                payload={"user_id": u.id},
            )
        )
        s.commit()
        print("Save privately; new recovery code: " + code)


if __name__ == "__main__":
    main()
