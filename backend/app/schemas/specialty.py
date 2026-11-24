from typing import Annotated
from pydantic import StringConstraints

CodigoEspecialidade = Annotated[str, StringConstraints(strip_whitespace=True, max_length=30, pattern=r"^[a-z0-9_]+$")]
