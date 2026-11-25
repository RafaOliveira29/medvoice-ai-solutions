from typing import Optional
from sqlalchemy import case, func, select
from sqlalchemy.orm import Session
from app.models.specialty import Specialty
from app.models.user import User

class SpecialtyRepository:
    def __init__(self, db: Session):
        self.db = db

    # trava compartilhada até o fim da requisição: a inativação da especialidade (trava exclusiva) espera a conta ser gravada
    def travar_para_uso(self, code: str) -> Optional[Specialty]:
        return self.db.query(Specialty).filter(Specialty.code == code).with_for_update(read=True).first()

    def travar_para_alterar(self, code: str) -> Optional[Specialty]:
        return self.db.query(Specialty).filter(Specialty.code == code).with_for_update().populate_existing().first()

    def listar_com_medicos(self, code: Optional[str] = None) -> list[tuple[Specialty, int, int]]:
        consulta = (
            select(
                Specialty,
                func.count(case((User.is_active.is_(True), User.id))),
                func.count(User.id),
            )
            .outerjoin(User, User.specialty == Specialty.code)
            .group_by(Specialty.code)
        )
        if code is not None:
            consulta = consulta.where(Specialty.code == code)
        return [tuple(linha) for linha in self.db.execute(consulta).all()]

    def contar_medicos_ativos(self, code: str) -> int:
        return self.db.execute(
            select(func.count(User.id)).where(User.specialty == code, User.is_active.is_(True))
        ).scalar_one()

    def adicionar(self, especialidade: Specialty) -> None:
        self.db.add(especialidade)
        self.db.flush()

    def renomear(self, especialidade: Specialty, nome: str) -> None:
        especialidade.name = nome
        self.db.flush()

    def excluir(self, especialidade: Specialty) -> None:
        self.db.delete(especialidade)
        self.db.flush()

    def confirmar(self) -> None:
        self.db.commit()

    def desfazer(self) -> None:
        self.db.rollback()
