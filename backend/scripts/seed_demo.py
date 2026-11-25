import argparse
import sys
from dataclasses import dataclass
from datetime import date, datetime, time, timedelta
from enum import Enum
from io import BytesIO
from pathlib import Path
from typing import Optional, Sequence

# roda por caminho (python backend/scripts/seed_demo.py), fora do pacote: o app precisa estar no sys.path
sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from pypdf import PdfWriter
from pypdf.generic import DecodedStreamObject, DictionaryObject, NameObject
from sqlalchemy import func
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session
from app.database import SessionLocal
from app.models.appointment import Appointment
from app.models.consultation import LAUDO_MAXIMO, Consultation
from app.models.doctor_schedule import DoctorSchedule
from app.models.enums import (
    CausaErroProcessamento,
    OrigemAgendamento,
    OrigemConsulta,
    OrigemResultado,
    Papel,
    StatusAgendamento,
    StatusConsulta,
)
from app.models.exam_request import ExamRequest, ExamRequestItem
from app.models.exam_result import ExamResult
from app.models.patient import Patient
from app.models.user import User
from app.repositories.user import UserRepository
from app.services.appointment import INDICE_DO_HORARIO_ATIVO, violou_restricao
from app.services.consultation import HORA_DO_LAUDO_IMPORTADO
from app.utils.datetime import agora, combinar, fuso_local
from app.utils.documento import apagar_documento, gravar_pdf, validar_pdf
from scripts.criar_usuario import EMAIL_DA_CARDIOLOGISTA, EMAIL_DA_CLINICA, EMAIL_DA_RECEPCAO, USUARIOS_DA_DEMO

PREFIXO_DO_MARCADOR = "seed-demo:"
DURACAO_DA_CONSULTA_MIN = 30
DIAS_UTEIS = range(0, 5)
TURNOS = ((time(8, 0), time(12, 0)), (time(13, 0), time(18, 0)))
JANELAS = {(dia, inicio, fim) for dia in DIAS_UTEIS for inicio, fim in TURNOS}
AVISO_SEM_ADMINISTRADOR = "Sem conta de administrador: rode python scripts/criar_admin.py"

class Atendimento(str, Enum):
    IA = "ia"
    A_MAO = "a_mao"
    FALHA = "falha"

@dataclass(frozen=True)
class FichaDaDemo:
    name: str
    email: str
    age: int
    gender: str
    phone: str

@dataclass(frozen=True)
class AgendamentoDaDemo:
    marcador: int
    medica: str
    paciente: str
    dias_uteis: int
    hora: time
    status: StatusAgendamento
    laudo: Optional[str] = None
    atendimento: Atendimento = Atendimento.IA
    titulo: Optional[str] = None
    transcricao: Optional[str] = None

@dataclass(frozen=True)
class Resumo:
    pacientes_criados: int
    agendamentos: int
    consultas_de_ensaio: int
    documentos_gravados: int

class SeedRecusado(Exception):
    pass

MARIANA = "mariana.prado@pacientes.medvoice.local"
JOAO = "joao.ferreira@pacientes.medvoice.local"
BEATRIZ = "beatriz.nogueira@pacientes.medvoice.local"
ANTONIO = "antonio.ribeiro@pacientes.medvoice.local"
LUCIA = "lucia.mendes@pacientes.medvoice.local"
PAULO = "paulo.duarte@pacientes.medvoice.local"
CAMILA = "camila.rocha@pacientes.medvoice.local"
SERGIO = "sergio.almeida@pacientes.medvoice.local"

PACIENTES = (
    FichaDaDemo("Mariana Alves Prado", MARIANA, 34, "Feminino", "(19) 90000-0001"),
    FichaDaDemo("João Pedro Ferreira", JOAO, 52, "Masculino", "(19) 90000-0002"),
    FichaDaDemo("Beatriz Nogueira", BEATRIZ, 27, "Feminino", "(19) 90000-0003"),
    FichaDaDemo("Antônio Carlos Ribeiro", ANTONIO, 68, "Masculino", "(19) 90000-0004"),
    FichaDaDemo("Lúcia Mendes", LUCIA, 45, "Feminino", "(19) 90000-0005"),
    FichaDaDemo("Paulo Henrique Duarte", PAULO, 59, "Masculino", "(19) 90000-0006"),
    FichaDaDemo("Camila Rocha", CAMILA, 41, "Feminino", "(19) 90000-0007"),
    FichaDaDemo("Sérgio Almeida", SERGIO, 73, "Masculino", "(19) 90000-0008"),
)

LAUDO_RINITE = """### Identificação
Mariana Alves Prado, 34 anos, sexo feminino.

### Queixa principal
Coriza e espirros frequentes há três semanas.

### História
Sintomas pioram ao acordar e em contato com poeira. Nega febre e falta de ar. Sem alergia a medicamentos.

### Conduta
Lavagem nasal com soro fisiológico e corticoide nasal por 30 dias. Retorno se não houver melhora."""

LAUDO_DIABETES = """### Identificação
João Pedro Ferreira, 52 anos, sexo masculino.

### Queixa principal
Acompanhamento de diabetes tipo 2.

### História
Em uso de metformina há dois anos, com boa adesão. Refere dieta irregular nos últimos meses. Nega sintomas de hipoglicemia.

### Conduta
Mantida a metformina. Solicitada hemoglobina glicada e orientada dieta. Retorno em três meses com os exames."""

LAUDO_HIPERTENSAO = """### Identificação
Paulo Henrique Duarte, 59 anos, sexo masculino.

### Queixa principal
Pressão alta em medidas feitas em casa.

### História
Hipertensão há oito anos, em uso de losartana. Medidas recentes acima do habitual. Nega dor no peito e falta de ar.

### Conduta
Ajustada a dose da losartana. Solicitado eletrocardiograma e orientada a redução de sal. Retorno em 30 dias."""

LAUDO_PALPITACAO = """### Identificação
Camila Rocha, 41 anos, sexo feminino.

### Queixa principal
Palpitações ocasionais há dois meses.

### História
Episódios curtos, sem desmaio, relacionados a noites mal dormidas e consumo de café. Sem doença cardíaca conhecida.

### Conduta
Orientada a redução de cafeína. Solicitados eletrocardiograma e holter de 24 horas. Retorno com os exames."""

LAUDO_LOMBALGIA = """### Identificação
Lúcia Mendes, 45 anos, sexo feminino.

### Queixa principal
Dor na região lombar há dez dias.

### História
Dor iniciada depois de carregar peso, pior ao final do dia e ao ficar muito tempo sentada. Sem irradiação para as pernas, sem formigamento e sem febre.

### Conduta
Analgésico e anti-inflamatório por cinco dias, compressa morna e alongamento orientado. Encaminhada à fisioterapia. Retorno se a dor persistir."""

LAUDO_ARTROSE = """### Identificação
Antônio Carlos Ribeiro, 68 anos, sexo masculino.

### Queixa principal
Dor no joelho direito ao caminhar.

### História
Dor há seis meses, pior ao subir escadas e no início da manhã, com rigidez que melhora em poucos minutos. Sem trauma recente.

### Conduta
Solicitada radiografia do joelho. Orientados analgésico nas crises, perda de peso e fortalecimento muscular. Retorno com o exame."""

LAUDO_ARRITMIA = """### Identificação
Sérgio Almeida, 73 anos, sexo masculino.

### Queixa principal
Retorno de acompanhamento de fibrilação atrial.

### História
Em uso de anticoagulante e betabloqueador, sem sangramentos. Nega palpitações e tontura desde a última consulta.

### Conduta
Mantidas as medicações. Solicitados exames de sangue de controle. Retorno em quatro meses."""

TRANSCRICAO_CANSACO = (
    "Doutora, eu venho sentindo um cansaço quando subo escada, e às vezes o coração dispara. "
    "Começou faz uns dois meses. Não desmaiei, não tenho dor no peito. Minha mãe tem pressão alta. "
    "Vamos fazer um eletrocardiograma e um ecocardiograma, e você volta com os resultados."
)

TRANSCRICAO_DIABETES = (
    "Estou tomando a metformina certinho faz dois anos, doutora, mas a dieta desandou nesses últimos meses. "
    "Não tive tremedeira nem suor frio. Vamos manter o remédio, pedir a hemoglobina glicada e você volta em três meses."
)

TRANSCRICAO_HIPERTENSAO = (
    "Medi a pressão em casa essa semana e deu acima do normal quase todo dia. Tomo a losartana faz oito anos. "
    "Sem dor no peito e sem falta de ar. Vou aumentar a dose, pedir um eletrocardiograma e você reduz o sal."
)

TRANSCRICAO_RINITE = (
    "Faz umas três semanas que eu acordo espirrando e com o nariz escorrendo, e piora com poeira. "
    "Não tive febre. Vamos fazer lavagem com soro e usar um corticoide no nariz por trinta dias."
)

TRANSCRICAO_PALPITACAO = (
    "De vez em quando o coração acelera do nada, principalmente quando durmo mal ou exagero no café. "
    "Nunca desmaiei. Vamos cortar a cafeína e fazer um eletrocardiograma e um holter de vinte e quatro horas."
)

TRANSCRICAO_ARTROSE = (
    "O joelho direito dói quando eu caminho, e subir escada ficou difícil. De manhã ele fica duro, mas solta logo. "
    "Vamos fazer uma radiografia, e o senhor começa o fortalecimento e toma o analgésico só na crise."
)

TRANSCRICAO_ARRITMIA = (
    "Continuo com o anticoagulante e o remédio do coração, não tive sangramento nenhum. "
    "Também não senti mais o coração disparado nem tontura. Mantemos tudo, pedimos os exames de sangue e retorno em quatro meses."
)

AGENDAMENTOS = (
    AgendamentoDaDemo(
        1, EMAIL_DA_CLINICA, JOAO, -1, time(9, 0), StatusAgendamento.REALIZADO, LAUDO_DIABETES,
        transcricao=TRANSCRICAO_DIABETES,
    ),
    AgendamentoDaDemo(2, EMAIL_DA_CLINICA, BEATRIZ, -1, time(10, 0), StatusAgendamento.FALTOU),
    AgendamentoDaDemo(
        3, EMAIL_DA_CARDIOLOGISTA, PAULO, -1, time(14, 0), StatusAgendamento.REALIZADO, LAUDO_HIPERTENSAO,
        titulo="Ajuste da losartana", transcricao=TRANSCRICAO_HIPERTENSAO,
    ),
    AgendamentoDaDemo(4, EMAIL_DA_CARDIOLOGISTA, SERGIO, -1, time(15, 0), StatusAgendamento.CANCELADO),
    AgendamentoDaDemo(
        5, EMAIL_DA_CLINICA, MARIANA, 0, time(8, 0), StatusAgendamento.REALIZADO, LAUDO_RINITE,
        transcricao=TRANSCRICAO_RINITE,
    ),
    AgendamentoDaDemo(6, EMAIL_DA_CLINICA, ANTONIO, 0, time(8, 30), StatusAgendamento.FALTOU),
    AgendamentoDaDemo(7, EMAIL_DA_CLINICA, LUCIA, 0, time(9, 0), StatusAgendamento.CANCELADO),
    AgendamentoDaDemo(8, EMAIL_DA_CLINICA, BEATRIZ, 0, time(15, 0), StatusAgendamento.CONFIRMADO),
    AgendamentoDaDemo(9, EMAIL_DA_CLINICA, JOAO, 0, time(15, 30), StatusAgendamento.AGENDADO),
    AgendamentoDaDemo(
        10, EMAIL_DA_CARDIOLOGISTA, CAMILA, 0, time(9, 30), StatusAgendamento.REALIZADO, LAUDO_PALPITACAO,
        transcricao=TRANSCRICAO_PALPITACAO,
    ),
    AgendamentoDaDemo(11, EMAIL_DA_CARDIOLOGISTA, PAULO, 0, time(10, 30), StatusAgendamento.CONFIRMADO),
    AgendamentoDaDemo(12, EMAIL_DA_CARDIOLOGISTA, SERGIO, 0, time(16, 0), StatusAgendamento.AGENDADO),
    AgendamentoDaDemo(13, EMAIL_DA_CLINICA, ANTONIO, 1, time(9, 0), StatusAgendamento.AGENDADO),
    AgendamentoDaDemo(14, EMAIL_DA_CLINICA, LUCIA, 1, time(15, 0), StatusAgendamento.AGENDADO),
    AgendamentoDaDemo(15, EMAIL_DA_CARDIOLOGISTA, CAMILA, 2, time(14, 0), StatusAgendamento.AGENDADO),
    AgendamentoDaDemo(
        16, EMAIL_DA_CLINICA, LUCIA, -2, time(11, 0), StatusAgendamento.REALIZADO, LAUDO_LOMBALGIA,
        atendimento=Atendimento.A_MAO,
    ),
    AgendamentoDaDemo(
        17, EMAIL_DA_CARDIOLOGISTA, BEATRIZ, 0, time(11, 30), StatusAgendamento.REALIZADO,
        atendimento=Atendimento.FALHA, transcricao=TRANSCRICAO_CANSACO,
    ),
    AgendamentoDaDemo(
        18, EMAIL_DA_CLINICA, ANTONIO, -10, time(10, 0), StatusAgendamento.REALIZADO, LAUDO_ARTROSE,
        transcricao=TRANSCRICAO_ARTROSE,
    ),
    AgendamentoDaDemo(
        19, EMAIL_DA_CARDIOLOGISTA, SERGIO, -7, time(9, 0), StatusAgendamento.REALIZADO, LAUDO_ARRITMIA,
        transcricao=TRANSCRICAO_ARRITMIA,
    ),
    AgendamentoDaDemo(20, EMAIL_DA_CLINICA, MARIANA, -4, time(14, 0), StatusAgendamento.FALTOU),
    AgendamentoDaDemo(21, EMAIL_DA_CARDIOLOGISTA, CAMILA, -3, time(16, 30), StatusAgendamento.CANCELADO),
    AgendamentoDaDemo(22, EMAIL_DA_CLINICA, JOAO, 3, time(10, 30), StatusAgendamento.AGENDADO),
    AgendamentoDaDemo(23, EMAIL_DA_CARDIOLOGISTA, PAULO, 4, time(8, 30), StatusAgendamento.CONFIRMADO),
    AgendamentoDaDemo(24, EMAIL_DA_CLINICA, LUCIA, 6, time(13, 30), StatusAgendamento.AGENDADO),
    AgendamentoDaDemo(25, EMAIL_DA_CARDIOLOGISTA, SERGIO, 8, time(11, 0), StatusAgendamento.AGENDADO),
    AgendamentoDaDemo(26, EMAIL_DA_CARDIOLOGISTA, CAMILA, 10, time(15, 0), StatusAgendamento.AGENDADO),
    AgendamentoDaDemo(27, EMAIL_DA_CLINICA, MARIANA, 12, time(9, 30), StatusAgendamento.AGENDADO),
)

MARCADOR_DO_PEDIDO = 1
EXAMES_DO_PEDIDO = ("Hemoglobina glicada", "Glicemia de jejum")
INDICACAO_DO_PEDIDO = "Controle do diabetes tipo 2 em uso de metformina."
EXAME_DO_RESULTADO = "Hemoglobina glicada"
TITULO_DO_RESULTADO = "Hemoglobina glicada (HbA1c)"
NOME_DO_RESULTADO = "hemoglobina-glicada-laboratorio-vale-verde.pdf"
HORA_DO_RESULTADO = time(7, 30)
LINHAS_DO_RESULTADO = (
    "LABORATÓRIO VALE VERDE - Análises Clínicas",
    "Paciente: João Pedro Ferreira    Idade: 52 anos",
    "Exame: Hemoglobina glicada (HbA1c)",
    "Método: cromatografia líquida de alta eficiência",
    "Resultado: 7,4 %",
    "Valores de referência: normal abaixo de 5,7 %; meta no diabetes abaixo de 7,0 %",
    "Glicemia média estimada: 166 mg/dL",
)

TITULO_DO_IMPORTADO = "Ecocardiograma transtorácico"
CLINICA_DO_IMPORTADO = "Centro de Diagnóstico Vale Verde"
MEDICO_DO_IMPORTADO = "Dr. Ricardo Lemos"
NOME_DO_IMPORTADO = "ecocardiograma-centro-de-diagnostico-vale-verde.pdf"
DIAS_ANTES_DO_IMPORTADO = 30
LINHAS_DO_IMPORTADO = (
    "CENTRO DE DIAGNÓSTICO VALE VERDE",
    "Ecocardiograma transtorácico",
    "Paciente: Camila Rocha    Idade: 41 anos",
    "Médico responsável: Dr. Ricardo Lemos",
    "Achados",
    "Câmaras cardíacas de dimensões normais. Valvas sem alterações estruturais.",
    "Fração de ejeção do ventrículo esquerdo de 64 %, com função sistólica preservada.",
    "Conclusão",
    "Ecocardiograma dentro dos limites da normalidade.",
)

def dia_util(ancora: date, deslocamento: int) -> date:
    passo = 1 if deslocamento > 0 else -1
    dia = ancora
    for _ in range(abs(deslocamento)):
        dia += timedelta(days=passo)
        while dia.weekday() not in DIAS_UTEIS:
            dia += timedelta(days=passo)
    return dia

def _escapar_no_pdf(linha: str) -> str:
    return linha.replace("\\", "\\\\").replace("(", "\\(").replace(")", "\\)")

# a fonte padrão com WinAnsi deixa o texto acentuado extraível, como num PDF de laboratório
def pdf_da_demo(linhas: Sequence[str]) -> bytes:
    escritor = PdfWriter()
    pagina = escritor.add_blank_page(width=595, height=842)
    fonte = DictionaryObject(
        {
            NameObject("/Type"): NameObject("/Font"),
            NameObject("/Subtype"): NameObject("/Type1"),
            NameObject("/BaseFont"): NameObject("/Helvetica"),
            NameObject("/Encoding"): NameObject("/WinAnsiEncoding"),
        }
    )
    pagina[NameObject("/Resources")] = DictionaryObject(
        {NameObject("/Font"): DictionaryObject({NameObject("/F1"): fonte})}
    )
    conteudo = DecodedStreamObject()
    conteudo.set_data(
        "\n".join(
            f"BT /F1 11 Tf 56 {780 - 18 * indice} Td ({_escapar_no_pdf(linha)}) Tj ET"
            for indice, linha in enumerate(linhas)
        ).encode("cp1252")
    )
    pagina.replace_contents(conteudo)
    saida = BytesIO()
    escritor.write(saida)
    return saida.getvalue()

def _contas_da_demo(db: Session) -> dict[str, User]:
    repository = UserRepository(db)
    contas = {usuario.email: repository.get_by_email(usuario.email) for usuario in USUARIOS_DA_DEMO}
    faltando = [
        usuario.email
        for usuario in USUARIOS_DA_DEMO
        if contas[usuario.email] is None
        or contas[usuario.email].role is not usuario.role
        or not contas[usuario.email].is_active
    ]
    if faltando:
        raise SeedRecusado(
            f"Falta conta ativa para {', '.join(faltando)}. Rode antes: python scripts/criar_usuario.py"
        )
    return contas

def _preparar_agenda_da_medica(db: Session, medica: User) -> None:
    medica.duracao_consulta_min = DURACAO_DA_CONSULTA_MIN
    atuais = db.query(DoctorSchedule).filter(DoctorSchedule.medico_id == medica.id).all()
    if len(atuais) == len(JANELAS) and {(j.dia_semana, j.hora_inicio, j.hora_fim) for j in atuais} == JANELAS:
        return
    for janela in atuais:
        db.delete(janela)
    db.add_all(
        DoctorSchedule(medico_id=medica.id, dia_semana=dia, hora_inicio=inicio, hora_fim=fim)
        for dia, inicio, fim in JANELAS
    )

def _fichas_da_demo(db: Session) -> tuple[dict[str, Patient], int]:
    fichas: dict[str, Patient] = {}
    criadas = 0
    for ficha in PACIENTES:
        existente = db.query(Patient).filter(func.lower(Patient.email) == ficha.email).first()
        if existente is None:
            existente = Patient(
                name=ficha.name, email=ficha.email, age=ficha.age, gender=ficha.gender, phone=ficha.phone
            )
            db.add(existente)
            criadas += 1
        fichas[ficha.email] = existente
    db.flush()
    return fichas, criadas

def _marcados(db: Session) -> dict[str, Appointment]:
    linhas = db.query(Appointment).filter(Appointment.observacao.like(f"{PREFIXO_DO_MARCADOR}%")).all()
    # o índice único não é adiável: um marcado que ainda não se moveu barraria outro que chega ao horário dele,
    # e por isso todos saem do predicado do índice antes de qualquer um receber o horário novo
    for linha in linhas:
        linha.status = StatusAgendamento.FALTOU
        linha.cancelado_em = None
        linha.cancelado_por_user_id = None
    db.flush()
    return {linha.observacao: linha for linha in linhas}

def _consulta_do_atendimento(
    db: Session,
    atual: Optional[Consultation],
    item: AgendamentoDaDemo,
    paciente: Patient,
    medica: User,
    inicio: datetime,
    fim: datetime,
) -> Consultation:
    # a falha é a do Gemini depois do Whisper: fica a transcrição, sem laudo e fora do portal, à espera do texto da médica
    falhou = item.atendimento is Atendimento.FALHA
    consulta = atual or Consultation()
    consulta.paciente_id = paciente.id
    consulta.medico_id = medica.id
    consulta.data = inicio
    consulta.origem = OrigemConsulta.IA_LOCAL
    consulta.titulo = item.titulo
    consulta.transcricao = item.transcricao
    consulta.laudo = item.laudo
    consulta.laudo_a_mao = item.atendimento is Atendimento.A_MAO
    consulta.verificacao_laudo = None
    consulta.status = StatusConsulta.ERRO_PROCESSAMENTO if falhou else StatusConsulta.FINALIZADA
    consulta.erro_detalhe = CausaErroProcessamento.LAUDO if falhou else None
    consulta.liberado_em = None if falhou else fim
    if atual is None:
        db.add(consulta)
    db.flush()
    return consulta

def _gravar_agendamentos(
    db: Session, ancora: date, contas: dict[str, User], fichas: dict[str, Patient]
) -> tuple[int, dict[int, Consultation]]:
    marcados = _marcados(db)
    fuso = fuso_local()
    consultas_de_ensaio = 0
    consultas: dict[int, Consultation] = {}
    for item in AGENDAMENTOS:
        marcador = f"{PREFIXO_DO_MARCADOR}{item.marcador:02d}"
        medica, paciente = contas[item.medica], fichas[item.paciente]
        inicio = combinar(dia_util(ancora, item.dias_uteis), item.hora, fuso)
        fim = inicio + timedelta(minutes=DURACAO_DA_CONSULTA_MIN)
        agendamento = marcados.get(marcador) or Appointment(observacao=marcador)
        vinculada = db.get(Consultation, agendamento.consultation_id) if agendamento.consultation_id else None
        realizado = item.status is StatusAgendamento.REALIZADO
        if vinculada is not None and not realizado:
            consultas_de_ensaio += 1
        consulta = _consulta_do_atendimento(db, vinculada, item, paciente, medica, inicio, fim) if realizado else None
        if consulta is not None:
            consultas[item.marcador] = consulta
        cancelado = item.status is StatusAgendamento.CANCELADO
        agendamento.medico_id = medica.id
        agendamento.paciente_id = paciente.id
        agendamento.inicio = inicio
        agendamento.fim = fim
        agendamento.status = item.status
        agendamento.origem = OrigemAgendamento.RECEPCAO
        agendamento.criado_por_user_id = contas[EMAIL_DA_RECEPCAO].id
        agendamento.consultation_id = consulta.id if consulta else None
        agendamento.cancelado_em = inicio - timedelta(days=1) if cancelado else None
        agendamento.cancelado_por_user_id = contas[EMAIL_DA_RECEPCAO].id if cancelado else None
        db.add(agendamento)
        try:
            db.flush()
        except IntegrityError as erro:
            if violou_restricao(erro, INDICE_DO_HORARIO_ATIVO):
                raise SeedRecusado(
                    f"Já existe um agendamento manual às {inicio:%d/%m/%Y %H:%M} com {item.medica}. "
                    "Cancele-o ou rode com outro --dia."
                ) from None
            raise
    return consultas_de_ensaio, consultas

def _pedido_de_exame(db: Session, consulta: Consultation) -> ExamRequest:
    pedido = db.query(ExamRequest).filter(ExamRequest.consultation_id == consulta.id).first()
    if pedido is None:
        pedido = ExamRequest(consultation_id=consulta.id)
        db.add(pedido)
    pedido.paciente_id = consulta.paciente_id
    pedido.medico_id = consulta.medico_id
    pedido.data = consulta.data
    pedido.indicacao_clinica = INDICACAO_DO_PEDIDO
    atuais = {exame.descricao for exame in pedido.exames}
    for ordem, descricao in enumerate(EXAMES_DO_PEDIDO):
        if descricao not in atuais:
            pedido.exames.append(ExamRequestItem(ordem=ordem, descricao=descricao))
    db.flush()
    return pedido

# achado pelo arquivo, não pelo exame: com o pedido apagado no ensaio, o mesmo resultado volta ao exame novo
def _resultado_do_exame(db: Session, pedido: ExamRequest, ancora: date, gravados: list[str]) -> None:
    conteudo = pdf_da_demo(LINHAS_DO_RESULTADO)
    texto = validar_pdf(BytesIO(conteudo), len(conteudo))
    resultado = (
        db.query(ExamResult)
        .filter(
            ExamResult.paciente_id == pedido.paciente_id,
            ExamResult.origem == OrigemResultado.MEDICO,
            ExamResult.nome_original == NOME_DO_RESULTADO,
        )
        .first()
    )
    if resultado is None:
        nome = gravar_pdf(BytesIO(conteudo))
        gravados.append(nome)
        resultado = ExamResult(arquivo=nome, nome_original=NOME_DO_RESULTADO, tamanho_bytes=len(conteudo))
        db.add(resultado)
    resultado.paciente_id = pedido.paciente_id
    resultado.exam_request_item_id = next(exame.id for exame in pedido.exames if exame.descricao == EXAME_DO_RESULTADO)
    resultado.origem = OrigemResultado.MEDICO
    resultado.enviado_por_user_id = pedido.medico_id
    resultado.titulo = TITULO_DO_RESULTADO
    resultado.texto = texto
    resultado.created_at = combinar(ancora, HORA_DO_RESULTADO, fuso_local())
    db.flush()

# achado pelo nome do arquivo, não pelo título: o título do importado é editável e o ensaio pode trocá-lo
def _laudo_importado(db: Session, paciente: Patient, medica: User, ancora: date, gravados: list[str]) -> None:
    conteudo = pdf_da_demo(LINHAS_DO_IMPORTADO)
    texto = validar_pdf(BytesIO(conteudo), len(conteudo))
    data_documento = ancora - timedelta(days=DIAS_ANTES_DO_IMPORTADO)
    consulta = (
        db.query(Consultation)
        .filter(
            Consultation.paciente_id == paciente.id,
            Consultation.origem == OrigemConsulta.IMPORTADO,
            Consultation.nome_original == NOME_DO_IMPORTADO,
        )
        .first()
    )
    if consulta is None:
        nome = gravar_pdf(BytesIO(conteudo))
        gravados.append(nome)
        consulta = Consultation(
            origem=OrigemConsulta.IMPORTADO, arquivo=nome, nome_original=NOME_DO_IMPORTADO, tamanho_bytes=len(conteudo)
        )
        db.add(consulta)
    consulta.paciente_id = paciente.id
    consulta.medico_id = medica.id
    consulta.data = combinar(data_documento, HORA_DO_LAUDO_IMPORTADO, fuso_local())
    consulta.status = StatusConsulta.FINALIZADA
    consulta.laudo = texto[:LAUDO_MAXIMO] if texto else None
    consulta.titulo = TITULO_DO_IMPORTADO
    consulta.clinica_origem = CLINICA_DO_IMPORTADO
    consulta.medico_externo = MEDICO_DO_IMPORTADO
    consulta.data_documento = data_documento
    consulta.liberado_em = None
    db.flush()

def semear(db: Session, ancora: date) -> Resumo:
    if ancora.weekday() not in DIAS_UTEIS:
        raise SeedRecusado(f"{ancora:%d/%m/%Y} cai no fim de semana, sem agenda. Rode com --dia num dia útil.")
    gravados: list[str] = []
    try:
        contas = _contas_da_demo(db)
        for email in (EMAIL_DA_CLINICA, EMAIL_DA_CARDIOLOGISTA):
            _preparar_agenda_da_medica(db, contas[email])
        fichas, criadas = _fichas_da_demo(db)
        consultas_de_ensaio, consultas = _gravar_agendamentos(db, ancora, contas, fichas)
        pedido = _pedido_de_exame(db, consultas[MARCADOR_DO_PEDIDO])
        _resultado_do_exame(db, pedido, ancora, gravados)
        _laudo_importado(db, fichas[CAMILA], contas[EMAIL_DA_CARDIOLOGISTA], ancora, gravados)
        db.commit()
    # o PDF só fica se a linha ficar; os gravados em rodadas anteriores nunca saem
    except BaseException:
        db.rollback()
        for nome in gravados:
            apagar_documento(nome)
        raise
    return Resumo(criadas, len(AGENDAMENTOS), consultas_de_ensaio, len(gravados))

def tem_administrador_ativo(db: Session) -> bool:
    return (
        db.query(User.id).filter(User.role == Papel.ADMINISTRADOR, User.is_active.is_(True)).first() is not None
    )

def criar_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(description="Carrega os dados da demonstração, sem criar conta nem pedir senha.")
    parser.add_argument("--dia", type=date.fromisoformat, help="dia útil da demonstração, AAAA-MM-DD (padrão: hoje)")
    return parser

def main(argumentos: Optional[Sequence[str]] = None) -> int:
    dia = criar_parser().parse_args(argumentos).dia or agora().astimezone(fuso_local()).date()
    with SessionLocal() as db:
        try:
            resumo = semear(db, dia)
        except SeedRecusado as erro:
            print(erro)
            return 1
        sem_administrador = not tem_administrador_ativo(db)
    print(
        f"Demonstração pronta para {dia:%d/%m/%Y}: {resumo.agendamentos} agendamentos, "
        f"{resumo.pacientes_criados} fichas novas, {resumo.consultas_de_ensaio} consultas de ensaio mantidas no histórico, "
        f"{resumo.documentos_gravados} PDFs novos."
    )
    if sem_administrador:
        print(AVISO_SEM_ADMINISTRADOR)
    return 0

if __name__ == "__main__":
    sys.exit(main())
