import logging

from fastapi import FastAPI, Request
from fastapi.responses import JSONResponse
from sqlalchemy.exc import SQLAlchemyError

from app.routes import router
from app.settings import ConfigurationError

app = FastAPI(title="Mon Trello API", version="0.1.0", debug=False)
app.include_router(router)
logger = logging.getLogger(__name__)


@app.exception_handler(SQLAlchemyError)
@app.exception_handler(ConfigurationError)
async def unavailable_database(request: Request, exc: Exception) -> JSONResponse:
    # Ni SQL, paramètres, contenu utilisateur ou URL de connexion dans les journaux.
    logger.error("Base de données indisponible (%s).", type(exc).__name__)
    return JSONResponse(status_code=503, content={"detail": "Base de données indisponible."})
