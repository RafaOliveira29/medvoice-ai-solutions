import re
import sys
from pathlib import Path

# roda por caminho (python backend/scripts/criar_admin.py), fora do pacote: o app precisa estar no sys.path
sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from app.database import SessionLocal
from app.models.enums import Papel
from app.models.user import User
from app.repositories.user import UserRepository
from app.utils.datetime import agora
from app.utils.security import hash_senha
from scripts.criar_usuario import ler_senha

FORMATO_DE_EMAIL = re.compile(r"^\S+@\S+\.\S+$")

def ler_nome() -> str:
    while True:
        nome = input("Nome do administrador: ").strip()
        if nome:
            return nome
        print("O nome não pode ficar vazio.")

def ler_email() -> str:
    while True:
        email = input("E-mail do administrador: ").strip().lower()
        if FORMATO_DE_EMAIL.match(email):
            return email
        print("Digite um e-mail válido.")

def criar_admin() -> bool:
    nome, email = ler_nome(), ler_email()
    with SessionLocal() as db:
        repository = UserRepository(db)
        if repository.get_by_email(email):
            print(f"{email} já pertence a uma conta: nada alterado.")
            return False
        senha = ler_senha(email)
        repository.create(
            User(
                name=nome,
                email=email,
                role=Papel.ADMINISTRADOR,
                password_hash=hash_senha(senha),
                password_changed_at=agora(),
            )
        )
    print(f"{email} criado ({Papel.ADMINISTRADOR.value}).")
    return True

if __name__ == "__main__":
    sys.exit(0 if criar_admin() else 1)
