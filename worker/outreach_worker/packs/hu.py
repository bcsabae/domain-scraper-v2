from __future__ import annotations

from ..kinds.providers import hu_beszamolo
from .contribution import PackContribution

CONTRIBUTION = PackContribution("hu", registry_providers=(hu_beszamolo.PLUGIN,))
