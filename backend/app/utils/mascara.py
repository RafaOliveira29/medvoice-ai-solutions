def mascarar_email(email: str) -> str:
    usuario, _, dominio = email.partition("@")
    # o resultado vai para log e resposta: uma quebra de linha escapada não forja uma linha nova
    return f"{usuario[:1]}***@{dominio}".encode("unicode_escape").decode("ascii")
