from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session
from app.exceptions import AuthenticationError, BusinessRuleError, InvalidDataError
from app.models.user import User
from app.repositories.user import UserRepository
from app.schemas.auth import CurrentUser
from app.schemas.perfil import PerfilResponse, PerfilUpdate
from app.services.admin import MENSAGEM_EMAIL_EM_USO
from app.services.auth import AuthService
from app.services.policies import assert_pode_editar_o_proprio_perfil

MENSAGEM_SENHA_PARA_TROCAR_EMAIL = "Para trocar o e-mail, informe a senha atual."

class PerfilService:
    def __init__(self, db: Session):
        self.db = db
        self.users = UserRepository(db)
        self.auth = AuthService(db)

    def ler(self, usuario: CurrentUser) -> PerfilResponse:
        assert_pode_editar_o_proprio_perfil(usuario)
        return PerfilResponse.model_validate(self._conta(usuario, para_atualizar=False))

    def alterar(self, usuario: CurrentUser, dados: PerfilUpdate) -> PerfilResponse:
        assert_pode_editar_o_proprio_perfil(usuario)
        conta = self._conta(usuario, para_atualizar=True)
        campos: dict[str, object] = {"name": dados.name, "phone": dados.phone}
        if dados.email != conta.email.strip().lower():
            # o e-mail é o login e o destino do link de redefinição: com uma sessão roubada, trocá-lo entregaria a conta
            if dados.senha_atual is None:
                raise InvalidDataError(MENSAGEM_SENHA_PARA_TROCAR_EMAIL)
            # a senha antes do e-mail em uso: sem ela, a sessão não descobre quais e-mails têm conta
            self.auth.conferir_senha_atual(conta, dados.senha_atual)
            if self.users.get_by_email(dados.email) is not None:
                raise BusinessRuleError(MENSAGEM_EMAIL_EM_USO)
            campos["email"] = dados.email
        self.users.alterar(conta, campos)
        try:
            self.db.commit()
        except IntegrityError:
            self.db.rollback()
            # a conferência acima não segura dois pedidos simultâneos: o índice único decide, com a mesma resposta
            raise BusinessRuleError(MENSAGEM_EMAIL_EM_USO) from None
        self.db.refresh(conta)
        return PerfilResponse.model_validate(conta)

    def _conta(self, usuario: CurrentUser, para_atualizar: bool) -> User:
        conta = self.users.get_by_id_para_atualizar(usuario.id) if para_atualizar else self.users.get_by_id(usuario.id)
        if conta is None:
            raise AuthenticationError()
        return conta
