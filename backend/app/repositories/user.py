from datetime import datetime
from typing import Optional
from sqlalchemy import case, func, select, update
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Query, Session
from app.models.enums import Especialidade, Papel
from app.models.user import User

class UserRepository:
    def __init__(self, db: Session):
        self.db = db

    def get_by_id(self, user_id: int) -> Optional[User]:
        return self.db.query(User).filter(User.id == user_id).first()

    def get_medico_ativo(self, medico_id: int) -> Optional[User]:
        return self._medicos_ativos().filter(User.id == medico_id).first()

    def listar_medicos_ativos(self, specialty: Optional[Especialidade]) -> list[User]:
        consulta = self._medicos_ativos()
        if specialty is not None:
            consulta = consulta.filter(User.specialty == specialty)
        return consulta.order_by(User.name, User.id).all()

    def _medicos_ativos(self) -> Query:
        return self.db.query(User).filter(User.role == Papel.MEDICO, User.is_active.is_(True))

    def get_by_email(self, email: str) -> Optional[User]:
        return self.db.query(User).filter(func.lower(User.email) == email.strip().lower()).first()

    def travar(self, user_id: int) -> bool:
        return self.db.execute(select(User.id).where(User.id == user_id).with_for_update()).first() is not None

    def create(self, user: User) -> User:
        self.db.add(user)
        self._commit()
        self.db.refresh(user)
        return user

    def adicionar(self, user: User) -> User:
        self.db.add(user)
        self._flush()
        return user

    def trocar_email(self, user: User, email: str) -> None:
        user.email = email
        self._flush()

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

    def incrementar_token_version(self, user_id: int) -> None:
        self.db.execute(
            update(User)
            .where(User.id == user_id)
            .values(token_version=User.token_version + 1)
            .execution_options(synchronize_session=False)
        )
        self._commit()

    def definir_senha(self, user_id: int, password_hash: str, momento: datetime) -> int:
        token_version = self.gravar_senha(user_id, password_hash, momento)
        self._commit()
        return token_version

    # sem commit: serve de efeito dentro da transação de quem consome o link, que commita uma vez só
    def gravar_senha(self, user_id: int, password_hash: str, momento: datetime) -> int:
        # devolve a versão que o próprio UPDATE gravou: um logout simultâneo deixaria a da memória para trás
        return self.db.execute(
            update(User)
            .where(User.id == user_id)
            .values(
                password_hash=password_hash,
                password_changed_at=momento,
                token_version=User.token_version + 1,
                failed_attempts=0,
                locked_until=None,
            )
            .returning(User.token_version)
            .execution_options(synchronize_session=False)
        ).scalar_one()

    def _commit(self) -> None:
        try:
            self.db.commit()
        except IntegrityError:
            self.db.rollback()
            raise

    def _flush(self) -> None:
        try:
            self.db.flush()
        except IntegrityError:
            self.db.rollback()
            raise
