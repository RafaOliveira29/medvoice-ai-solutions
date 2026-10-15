from abc import ABC, abstractmethod

class BaseEmailService(ABC):
    @abstractmethod
    def enviar(self, destinatario: str, assunto: str, corpo: str) -> bool:
        pass
