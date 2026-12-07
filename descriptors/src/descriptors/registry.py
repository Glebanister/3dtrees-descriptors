"""The extractor registry: every descriptor definition, in display order.

Extractors register with `@descriptor(...)` in `descriptors.extractors`.
Names are permanent: retire a descriptor by setting `state="deprecated"`,
never by deleting or reusing its name. Bump `version` when values can change.
"""

from __future__ import annotations

from typing import Any

from descriptors.model import CATEGORIES, Definition

DEFINITIONS: list[Definition] = []


def descriptor(**fields: Any):
    """Register the decorated function as a descriptor's extractor. It is
    called as `extract(inputs)` or, with `per_method`, `extract(inputs, method)`."""

    def register(extract):
        found = Definition(extract=extract, **fields)
        if found.category not in CATEGORIES:
            raise ValueError(f"{found.name}: unknown category {found.category}")
        if any(d.name == found.name for d in DEFINITIONS):
            raise ValueError(f"{found.name} is registered twice")
        if (found.basis == "method") != (found.per_method is not None):
            raise ValueError(
                f"{found.name}: method descriptors, and only they, have variants"
            )
        DEFINITIONS.append(found)
        return extract

    return register


def definition(name: str) -> Definition:
    _load()
    for found in DEFINITIONS:
        if found.name == name:
            return found
    raise KeyError(name)


def definitions() -> list[Definition]:
    _load()
    return list(DEFINITIONS)


def _load() -> None:
    # Importing the extractor modules fills DEFINITIONS.
    from descriptors import extractors  # noqa: F401
