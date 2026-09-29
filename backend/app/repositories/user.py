from datetime import datetime
from typing import Optional
from sqlalchemy import case, func, update
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session
from app.models.user import User

class UserRepository:
    def __init__(self, db: Session):
        self.db = db

    def get_by_id(self, user_id: int) -> Optional[User]:
        return self.db.query(User).filter(User.id == user_id).first()

    def get_by_email(self, email: str) -> Optional[User]:
        return self.db.query(User).filter(func.lower(User.email) == email.strip().lower()).first()

    def create(self, user: User) -> User:
        self.db.add(user)
        self._commit()
        self.db.refresh(user)
        return user

    def registrar_falha(self, user_id: int, limite: int, bloqueio_ate: datetime) -> None:
        # incremento no próprio UPDATE (o SET lê a linha antiga): duas falhas simultâneas não se perdem
        self.db.execute(
            update(User)
            .where(User.id == user_id)
            .values(
                failed_attempts=User.failed_attempts + 1,
                locked_until=case((User.failed_attempts + 1 >= limite, bloqueio_ate), else_=User.locked_until),
            )
            .execution_options(synchronize_session=False)
        )
        self._commit()

    def zerar_falhas(self, user_id: int) -> None:
        self.db.execute(
            update(User)
            .where(User.id == user_id)
            .values(failed_attempts=0, locked_until=None)
            .execution_options(synchronize_session=False)
        )
        self._commit()

    def _commit(self) -> None:
        try:
            self.db.commit()
        except IntegrityError:
            self.db.rollback()
            raise
