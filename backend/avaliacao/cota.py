import json
import os
from pathlib import Path

LIMITE_DE_CHAMADAS = 40

def arquivo_padrao() -> Path:
    # fora do repositório e por usuário do Windows: apagar a pasta do projeto não devolve a cota
    return Path(os.environ["LOCALAPPDATA"]) / "MedVoice" / "avaliacao_laudo_chamadas.json"

class CotaEsgotada(Exception):
    pass

class Cota:
    def __init__(self, arquivo: Path, limite: int = LIMITE_DE_CHAMADAS) -> None:
        self.arquivo = arquivo
        self.limite = limite

    def usadas(self) -> int:
        if not self.arquivo.is_file():
            return 0
        return int(json.loads(self.arquivo.read_text(encoding="utf-8"))["usadas"])

    def restantes(self) -> int:
        return max(self.limite - self.usadas(), 0)

    def conferir_rodada(self, chamadas: int) -> None:
        if chamadas > self.restantes():
            raise CotaEsgotada(
                f"A rodada precisa de {chamadas} chamadas e restam {self.restantes()} de {self.limite}."
            )

    def registrar_chamada(self) -> None:
        if self.restantes() == 0:
            raise CotaEsgotada(f"As {self.limite} chamadas já foram usadas.")
        self.arquivo.parent.mkdir(parents=True, exist_ok=True)
        temporario = self.arquivo.with_suffix(".tmp")
        temporario.write_text(json.dumps({"usadas": self.usadas() + 1}), encoding="utf-8")
        temporario.replace(self.arquivo)
