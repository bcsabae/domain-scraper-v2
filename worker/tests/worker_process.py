import sys
import threading

from outreach_worker.app import main
from outreach_worker.handlers import HandlerRegistry


def never_finishes(job, control):
    threading.Event().wait()


if __name__ == "__main__":
    sys.exit(main(registry=HandlerRegistry({"crawl": never_finishes})))
