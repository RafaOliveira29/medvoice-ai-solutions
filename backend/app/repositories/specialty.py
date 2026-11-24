from typing import Optional
from sqlalchemy.orm import Session
from app.models.specialty import Specialty

class SpecialtyRepository:
    def __init__(self, db: Session):
        self.db = db

    # trava compartilhada até o fim da requisição: a inativação da especialidade (trava exclusiva) espera a conta ser gravada
    def travar_para_uso(self, code: str) -> Optional[Specialty]:
        return self.db.query(Specialty).filter(Specialty.code == code).with_for_update(read=True).first()
