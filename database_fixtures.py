"""Database lifetimes for tests that create or edit a catalog directly."""
import contextlib
import sqlite3
from pathlib import Path
from unittest import TestCase

from catalog_store import CatalogStore


def open_store(case: TestCase, path: Path) -> CatalogStore:
    store = CatalogStore(path)
    case.addCleanup(store.close)
    return store


@contextlib.contextmanager
def transaction(path: str | Path):
    # Finish the transaction before closing, including rollback on failure.
    with contextlib.closing(sqlite3.connect(path)) as db, db:
        yield db
