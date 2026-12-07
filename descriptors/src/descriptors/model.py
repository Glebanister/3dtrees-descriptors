"""What a descriptor declares and what the runner produces for it."""

from __future__ import annotations

from dataclasses import dataclass, field
from typing import Any, Callable, Literal

Basis = Literal["acquisition", "geometric", "method", "external"]
Cost = Literal["free", "light", "medium", "heavy"]
State = Literal["candidate", "shadow", "internal", "public", "deprecated"]
ValueType = Literal["number", "text", "boolean", "vector"]
Status = Literal["ok", "pending", "not_applicable", "failed", "invalid"]

CATEGORIES = (
    "acquisition",
    "location",
    "canopy",
    "terrain",
    "trees",
    "agreement",
    "quality",
)


class Pending(Exception):
    """An input is not published yet; the value follows when it is."""


class NotApplicable(Exception):
    """The descriptor has no meaning for this Dataset (never stored as zero)."""


class InputUnavailable(Exception):
    """A Product file could not be read (object storage failed): the whole job
    is retried instead of storing the descriptor as failed."""


@dataclass(frozen=True)
class Definition:
    """One descriptor at one extractor version. Bump `version` whenever the
    value for the same inputs can change; that queues a backfill."""

    name: str
    version: int
    label: str
    description: str
    category: str
    basis: Basis
    value_type: ValueType
    unit: str | None
    inputs: tuple[str, ...]
    """Names of the inputs read (`DatasetInputs.lineage` keys): `record`,
    `location`, `location-areas`, `summary`, or a Product as
    `<product-type>/<method>`, with `{method}` for the variant's Method."""
    cost: Cost
    state: State
    extract: Callable[..., Any] = field(compare=False, repr=False)
    bounds: tuple[float | None, float | None] = (None, None)
    per_method: str | None = None
    """The Product Type whose Methods give the variants (`tree-instances`)."""
    location_derived: bool = False
    website_filter: dict | None = None

    def registry_row(self) -> dict:
        """The row `sync_descriptor_definitions_v1` stores."""
        return {
            "name": self.name,
            "version": self.version,
            "label": self.label,
            "description": self.description,
            "category": self.category,
            "basis": self.basis,
            "value_type": self.value_type,
            "unit": self.unit,
            "inputs": list(self.inputs),
            "lower_bound": self.bounds[0],
            "upper_bound": self.bounds[1],
            "cost": self.cost,
            "state": self.state,
            "per_method": self.per_method,
            "location_derived": self.location_derived,
            "website_filter": self.website_filter,
        }


@dataclass(frozen=True)
class DescriptorValue:
    """One value row, as `record_descriptor_values_v1` stores it."""

    descriptor: str
    variant: str
    version: int
    status: Status
    value: Any = None
    message: str | None = None
    input_generations: dict[str, str] = field(default_factory=dict)

    @property
    def key(self) -> str:
        return f"{self.descriptor}[{self.variant}]" if self.variant else self.descriptor

    def row(self, value_type: ValueType) -> dict:
        number = text = vector = None
        if self.value is not None:
            if value_type == "number":
                number = float(self.value)
            elif value_type == "boolean":
                number = 1.0 if self.value else 0.0
            elif value_type == "vector":
                vector = [float(v) for v in self.value]
            else:
                text = str(self.value)
        return {
            "descriptor": self.descriptor,
            "variant": self.variant,
            "version": self.version,
            "status": self.status,
            "value_num": number,
            "value_text": text,
            "value_vec": vector,
            "message": self.message,
            "input_generations": self.input_generations,
        }
