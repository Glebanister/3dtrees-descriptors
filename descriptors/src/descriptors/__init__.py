"""Dataset descriptors: computed facts about one Dataset (P-3DT-257).

A descriptor is computed by an extractor from that Dataset's own record and
Products only. Extractors are pure functions registered in `registry`; the
runner (`runner.compute`) gives them their inputs, finds one variant per Method
where a descriptor has them, checks bounds and decides which stored values are
stale. Two front ends feed the runner the same `DatasetInputs`:

* `batch` reads Dataset folders the 3dtrees CLI downloaded (no database);
* `the 3dtrees API worker` reads the database and object storage, and
  records the values.
"""

from descriptors.model import (
    Definition,
    DescriptorValue,
    NotApplicable,
    Pending,
)
from descriptors.registry import DEFINITIONS, definition

__all__ = [
    "DEFINITIONS",
    "Definition",
    "DescriptorValue",
    "NotApplicable",
    "Pending",
    "definition",
]
