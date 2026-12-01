import logging

from api.main import main as start_api

logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s %(levelname)s [%(name)s] %(message)s",
)
logger = logging.getLogger(__name__)


def run():
    logger.info("Starting API server")
    start_api()


if __name__ == "__main__":
    run()
