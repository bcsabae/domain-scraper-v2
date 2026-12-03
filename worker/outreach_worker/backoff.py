from __future__ import annotations

import itertools
from collections.abc import Iterator
from dataclasses import dataclass

MAX_DOUBLINGS = 32


@dataclass(frozen=True)
class Backoff:
    initial: float
    maximum: float

    def delay(self, failures: int) -> float:
        if failures < 1:
            return 0.0
        return min(self.initial * 2 ** min(failures - 1, MAX_DOUBLINGS), self.maximum)

    def delays(self) -> Iterator[float]:
        return (self.delay(failures) for failures in itertools.count(1))
