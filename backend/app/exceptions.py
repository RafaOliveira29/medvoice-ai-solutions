from app.models.enums import CausaErroProcessamento

class NotFoundError(Exception):
    def __init__(self, mensagem: str = "Recurso não encontrado.") -> None:
        super().__init__(mensagem)

class InvalidDataError(Exception):
    def __init__(self, mensagem: str = "Os dados cadastrados não permitem esta operação.") -> None:
        super().__init__(mensagem)

class ForbiddenError(Exception):
    def __init__(self, mensagem: str = "Seu perfil não tem acesso a este recurso.") -> None:
        super().__init__(mensagem)

class InsufficientScopeError(ForbiddenError):
    pass

class BusinessRuleError(Exception):
    def __init__(self, mensagem: str = "A operação não é permitida pelas regras do sistema.") -> None:
        super().__init__(mensagem)

class PayloadTooLargeError(Exception):
    def __init__(self, mensagem: str = "O arquivo passa do tamanho permitido.") -> None:
        super().__init__(mensagem)

class AuthenticationError(Exception):
    def __init__(self, mensagem: str = "Sessão inválida ou expirada. Entre novamente.") -> None:
        super().__init__(mensagem)

class AccountLockedError(Exception):
    def __init__(
        self, retry_after: int, mensagem: str = "Muitas tentativas. Tente novamente em alguns minutos."
    ) -> None:
        super().__init__(mensagem)
        self.retry_after = retry_after

# a causa sai de um vocabulário fechado: o texto da exceção original pode trazer trecho do prompt, URL ou chave
class FalhaNaIA(Exception):
    def __init__(self, causa: CausaErroProcessamento) -> None:
        super().__init__(causa.value)
        self.causa = causa
