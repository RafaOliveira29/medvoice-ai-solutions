import shutil
from contextlib import asynccontextmanager
from typing import AsyncIterator, Callable, Optional
from fastapi import Depends, FastAPI, Request, status
from fastapi.encoders import jsonable_encoder
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from app.config import settings
from app.dependencies.auth import get_current_user
from app.exceptions import (
    AccountLockedError,
    AuthenticationError,
    BusinessRuleError,
    ForbiddenError,
    InsufficientScopeError,
    InvalidDataError,
    NotFoundError,
    PayloadTooLargeError,
)
from app.routers import (
    admin,
    appointment,
    auth,
    consultation,
    doctor,
    exam_request,
    exam_result,
    me,
    patient,
    perfil,
    prescription,
)
from app.services.consultation import encerrar_processamentos_interrompidos
from app.utils.logs import configurar_log_da_aplicacao, instalar_mascara_no_access_log

if shutil.which("ffmpeg") is None:
    print(
        "[AVISO] ffmpeg não encontrado no PATH. A transcrição de áudio (Whisper) irá falhar "
        "até que o ffmpeg seja instalado. Veja as instruções em backend/README.md."
    )

def _responder(
    status_code: int, headers: Optional[dict[str, str]] = None
) -> Callable[[Request, Exception], JSONResponse]:
    def handler(request: Request, exc: Exception) -> JSONResponse:
        return JSONResponse(status_code=status_code, content={"detail": str(exc)}, headers=headers)
    return handler

def _responder_conta_bloqueada(request: Request, exc: AccountLockedError) -> JSONResponse:
    return JSONResponse(
        status_code=status.HTTP_429_TOO_MANY_REQUESTS,
        content={"detail": str(exc)},
        headers={"Retry-After": str(exc.retry_after)},
    )

def _responder_validacao(request: Request, exc: RequestValidationError) -> JSONResponse:
    # o 422 padrão ecoa o valor enviado no campo "input": uma senha fora da política voltaria no corpo do erro
    erros = [{chave: valor for chave, valor in erro.items() if chave != "input"} for erro in exc.errors()]
    return JSONResponse(status_code=status.HTTP_422_UNPROCESSABLE_CONTENT, content={"detail": jsonable_encoder(erros)})

def registrar_handlers_de_dominio(aplicacao: FastAPI) -> None:
    aplicacao.add_exception_handler(InvalidDataError, _responder(status.HTTP_400_BAD_REQUEST))
    aplicacao.add_exception_handler(NotFoundError, _responder(status.HTTP_404_NOT_FOUND))
    aplicacao.add_exception_handler(ForbiddenError, _responder(status.HTTP_403_FORBIDDEN))
    # RFC 6750, 3.1: o token é válido, mas o escopo dele não abre esta rota
    aplicacao.add_exception_handler(
        InsufficientScopeError,
        _responder(status.HTTP_403_FORBIDDEN, {"WWW-Authenticate": 'Bearer error="insufficient_scope"'}),
    )
    aplicacao.add_exception_handler(BusinessRuleError, _responder(status.HTTP_409_CONFLICT))
    aplicacao.add_exception_handler(PayloadTooLargeError, _responder(status.HTTP_413_CONTENT_TOO_LARGE))
    aplicacao.add_exception_handler(
        AuthenticationError, _responder(status.HTTP_401_UNAUTHORIZED, {"WWW-Authenticate": "Bearer"})
    )
    aplicacao.add_exception_handler(AccountLockedError, _responder_conta_bloqueada)

@asynccontextmanager
async def ciclo_de_vida(aplicacao: FastAPI) -> AsyncIterator[None]:
    encerrar_processamentos_interrompidos()
    yield

app = FastAPI(
    title="MedVoice AI Solutions",
    description="API para gerenciamento de pacientes com consultas por áudio e IA",
    version="1.0.0",
    lifespan=ciclo_de_vida,
)

registrar_handlers_de_dominio(app)
app.add_exception_handler(RequestValidationError, _responder_validacao)
instalar_mascara_no_access_log()
configurar_log_da_aplicacao()

app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.CORS_ORIGINS,
    allow_methods=["GET", "POST", "PUT", "PATCH", "DELETE"],
    allow_headers=["Authorization", "Content-Type"],
    expose_headers=["Retry-After"],
)

# fail-closed: router de domínio nasce exigindo sessão; rota pública é ato explícito (tests/test_rotas_protegidas.py)
SESSAO_OBRIGATORIA = [Depends(get_current_user)]

app.include_router(auth.router)
app.include_router(patient.router, dependencies=SESSAO_OBRIGATORIA)
app.include_router(consultation.router, dependencies=SESSAO_OBRIGATORIA)
app.include_router(prescription.router, dependencies=SESSAO_OBRIGATORIA)
app.include_router(exam_request.router, dependencies=SESSAO_OBRIGATORIA)
app.include_router(exam_result.router, dependencies=SESSAO_OBRIGATORIA)
app.include_router(me.router, dependencies=SESSAO_OBRIGATORIA)
app.include_router(appointment.router, dependencies=SESSAO_OBRIGATORIA)
app.include_router(doctor.router, dependencies=SESSAO_OBRIGATORIA)
app.include_router(admin.router, dependencies=SESSAO_OBRIGATORIA)
app.include_router(perfil.router, dependencies=SESSAO_OBRIGATORIA)

@app.get("/")
def root():
    return {"message": "Bem-vindo à API do Sistema de Gerenciamento de Pacientes"}
