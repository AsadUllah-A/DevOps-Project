import os

from sqlalchemy import create_engine
from sqlalchemy.orm import declarative_base, sessionmaker

default_pg = (
    f"postgresql+psycopg://{os.getenv('DB_USER', 'pakcut')}:{os.getenv('DB_PASSWORD', 'pakcutpass')}"
    f"@{os.getenv('DB_HOST', 'localhost')}:{os.getenv('DB_PORT', '5432')}/{os.getenv('DB_NAME', 'pakcut')}"
)
DATABASE_URL = os.getenv("DATABASE_URL", default_pg)

is_sqlite = DATABASE_URL.startswith("sqlite")
connect_args = {"check_same_thread": False} if is_sqlite else {}
engine_kwargs = {"connect_args": connect_args}
if not is_sqlite:
    engine_kwargs.update({"pool_pre_ping": True, "pool_recycle": 300})
engine = create_engine(DATABASE_URL, **engine_kwargs)
SessionLocal = sessionmaker(autocommit=False, autoflush=False, bind=engine)
Base = declarative_base()


def get_db():
    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()