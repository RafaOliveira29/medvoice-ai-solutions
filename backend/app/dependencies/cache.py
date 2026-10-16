from fastapi import Response

# resposta que carrega token não pode ficar em cache de navegador nem de proxy (RFC 6749, 5.1)
def sem_cache(response: Response) -> None:
    response.headers["Cache-Control"] = "no-store"
    response.headers["Pragma"] = "no-cache"
