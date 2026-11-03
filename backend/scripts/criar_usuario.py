import sys
from dataclasses import dataclass
from getpass import getpass
from pathlib import Path
from typing import Optional

# roda por caminho (python backend/scripts/criar_usuario.py), fora do pacote: o app precisa estar no sys.path
sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from app.database import SessionLocal
from app.models.enums import Especialidade, Papel
from app.models.user import User
from app.repositories.user import UserRepository
from app.utils.datetime import agora
from app.utils.security import LIMITE_BCRYPT_BYTES, TAMANHO_MINIMO_SENHA, hash_senha, senha_cabe_no_bcrypt

@dataclass(frozen=True)
class UsuarioDaDemo:
    name: str
    email: str
    role: Papel
    specialty: Optional[Especialidade] = None
    crm: Optional[str] = None

EMAIL_DA_CLINICA = "medica@medvoice.local"
EMAIL_DA_CARDIOLOGISTA = "renata.vasconcelos@medvoice.local"
EMAIL_DA_RECEPCAO = "recepcao@medvoice.local"

USUARIOS_DA_DEMO = (
    UsuarioDaDemo(
        name="Dra. Helena Martins",
        email=EMAIL_DA_CLINICA,
        role=Papel.MEDICO,
        specialty=Especialidade.CLINICA_GERAL,
        crm="123456-SP",
    ),
    UsuarioDaDemo(
        name="Dra. Renata Vasconcelos",
        email=EMAIL_DA_CARDIOLOGISTA,
        role=Papel.MEDICO,
        specialty=Especialidade.CARDIOLOGIA,
        crm="234567-SP",
    ),
    UsuarioDaDemo(name="Carla Souza", email=EMAIL_DA_RECEPCAO, role=Papel.RECEPCIONISTA),
)

def ler_senha(email: str) -> str:
    while True:
        senha = getpass(f"Senha para {email}: ")
        if len(senha) < TAMANHO_MINIMO_SENHA:
            print(f"A senha precisa de pelo menos {TAMANHO_MINIMO_SENHA} caracteres.")
        elif not senha_cabe_no_bcrypt(senha):
            print(f"A senha passa de {LIMITE_BCRYPT_BYTES} bytes (letras acentuadas ocupam 2).")
        elif getpass("Repita a senha: ") != senha:
            print("As senhas não conferem.")
        else:
            return senha

def criar_usuarios_da_demo() -> None:
    with SessionLocal() as db:
        repository = UserRepository(db)
        for usuario in USUARIOS_DA_DEMO:
            if repository.get_by_email(usuario.email):
                print(f"{usuario.email} já existe: nada alterado.")
                continue
            senha = ler_senha(usuario.email)
            repository.create(
                User(
                    name=usuario.name,
                    email=usuario.email.strip().lower(),
                    role=usuario.role,
                    specialty=usuario.specialty,
                    crm=usuario.crm,
                    password_hash=hash_senha(senha),
                    password_changed_at=agora(),
                )
            )
            print(f"{usuario.email} criado ({usuario.role.value}).")

if __name__ == "__main__":
    criar_usuarios_da_demo()
