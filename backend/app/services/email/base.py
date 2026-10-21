from abc import ABC, abstractmethod
from typing import ClassVar

class BaseEmailService(ABC):
    # falso por padrão: uma estratégia nova só afirma que o e-mail saiu da máquina se declarar que entrega
    ENTREGA_DE_VERDADE: ClassVar[bool] = False

    @abstractmethod
    def enviar(self, destinatario: str, assunto: str, corpo: str) -> bool:
        pass
