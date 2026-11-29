from functools import lru_cache

MODEL = "BAAI/bge-large-en-v1.5"


@lru_cache
def _model():
    from sentence_transformers import SentenceTransformer

    return SentenceTransformer(MODEL)


def embed(text: str) -> list[float]:
    return _model().encode(text, normalize_embeddings=True).tolist()
