"""Run extractors over one Dataset's inputs.

For every definition and variant the runner works out the value's Lineage
(the current generation or fingerprint of each declared input), skips it when
a stored row of the same version already has that Lineage, and otherwise calls
the extractor. Statuses:

* `pending`: an input is not published yet (`Pending`), so a missing value is
  always explained;
* `not_applicable`: the descriptor has no meaning here (`NotApplicable`);
* `failed`: the extractor raised anything else (message kept), except
  `InputUnavailable`: a storage failure ends the run so the job is retried;
* `invalid`: the value is outside the declared bounds (value kept);
* `ok`.
"""

from __future__ import annotations

import logging
import math
from dataclasses import dataclass
from typing import Iterable

from descriptors.inputs import DatasetInputs
from descriptors.model import (
    Definition,
    DescriptorValue,
    InputUnavailable,
    NotApplicable,
    Pending,
    Status,
)

logger = logging.getLogger("descriptors")


@dataclass(frozen=True)
class Stored:
    descriptor: str
    variant: str
    version: int
    status: str
    input_generations: dict


def variants(definition: Definition, inputs: DatasetInputs) -> list[str]:
    """`['']` for a descriptor without variants; otherwise one per Method
    with a Product of the definition's `per_method` type."""
    if definition.per_method is None:
        return [""]
    if definition.per_method == "tree-instances":
        return sorted(inputs.tree_instances)
    return sorted(
        {
            a.method
            for a in inputs.assets.values()
            if a.product_type == definition.per_method and a.method
        }
    )


def lineage(
    definition: Definition, inputs: DatasetInputs, variant: str
) -> dict[str, str]:
    return {
        name.replace("{method}", variant): inputs.lineage(name, variant or None)
        for name in definition.inputs
    }


def compute(
    definitions: Iterable[Definition],
    inputs: DatasetInputs,
    stored: Iterable[Stored] = (),
    *,
    force: bool = False,
) -> list[DescriptorValue]:
    """The value rows that changed. With `force`, every row."""
    known = {(s.descriptor, s.variant, s.version): s for s in stored}
    out = []
    for definition in definitions:
        if definition.state == "deprecated":
            continue
        current = variants(definition, inputs)
        for variant in current:
            value = _one(definition, inputs, variant, known, force)
            if value is not None:
                out.append(value)
        out.extend(_retired(definition, current, known))
    return out


def _retired(definition, current, known) -> list[DescriptorValue]:
    """Stored variants of a Method that no longer has the Product (a
    contributed Product removed, a segmentation unselected): replaced by
    `not_applicable`, so their old values stop being current."""
    if definition.per_method is None:
        return []
    return [
        DescriptorValue(
            descriptor=definition.name,
            variant=s.variant,
            version=definition.version,
            status="not_applicable",
            message="the Method no longer has this Product",
        )
        for (name, variant, version), s in known.items()
        if name == definition.name
        and version == definition.version
        and variant not in current
        and s.status != "not_applicable"
    ]


def _one(definition, inputs, variant, known, force) -> DescriptorValue | None:
    base = dict(descriptor=definition.name, variant=variant, version=definition.version)
    try:
        generations = lineage(definition, inputs, variant)
    except Pending as reason:
        found = DescriptorValue(**base, status="pending", message=str(reason))
        return _changed(found, known, force)
    except NotApplicable as reason:
        found = DescriptorValue(**base, status="not_applicable", message=str(reason))
        return _changed(found, known, force)
    previous = known.get((definition.name, variant, definition.version))
    if (
        not force
        and previous is not None
        and previous.input_generations == generations
        and previous.status in ("ok", "invalid", "not_applicable")
    ):
        return None
    try:
        raw = (
            definition.extract(inputs, variant)
            if definition.per_method
            else definition.extract(inputs)
        )
    except Pending as reason:
        return DescriptorValue(
            **base, status="pending", message=str(reason), input_generations=generations
        )
    except NotApplicable as reason:
        return DescriptorValue(
            **base,
            status="not_applicable",
            message=str(reason),
            input_generations=generations,
        )
    except InputUnavailable:
        raise
    except Exception as error:  # an extractor bug or a broken file
        logger.warning(
            "Descriptor %s[%s] failed for Dataset %s",
            definition.name,
            variant,
            inputs.dataset_id,
            exc_info=True,
        )
        return DescriptorValue(
            **base,
            status="failed",
            message=f"{type(error).__name__}: {error}"[:2000],
            input_generations=generations,
        )
    status, message = _check(definition, raw)
    return DescriptorValue(
        **base, status=status, value=raw, message=message, input_generations=generations
    )


def _changed(found: DescriptorValue, known, force) -> DescriptorValue | None:
    previous = known.get((found.descriptor, found.variant, found.version))
    if (
        not force
        and previous is not None
        and previous.status == found.status
        and not previous.input_generations
    ):
        return None
    return found


def _check(definition: Definition, value) -> tuple[Status, str | None]:
    if value is None:
        return "failed", "the extractor returned no value"
    if definition.value_type == "number":
        if (
            isinstance(value, bool)
            or not isinstance(value, (int, float))
            or not math.isfinite(value)
        ):
            return "failed", f"not a finite number: {value!r}"
        low, high = definition.bounds
        if (low is not None and value < low) or (high is not None and value > high):
            return "invalid", f"{value} is outside [{low}, {high}]"
    elif definition.value_type == "boolean" and not isinstance(value, bool):
        return "failed", f"not a boolean: {value!r}"
    elif definition.value_type == "text" and not isinstance(value, str):
        return "failed", f"not text: {value!r}"
    return "ok", None
