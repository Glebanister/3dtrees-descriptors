"""Location descriptors, from the location areas STAC also uses (GADM 4.1,
RESOLVE Ecoregions 2017 at the stored location; `workers/location_areas.py`).
Not the `metadata` Product's biome, which only gates species in processing."""

from __future__ import annotations

from descriptors.inputs import DatasetInputs
from descriptors.model import NotApplicable
from descriptors.registry import descriptor


@descriptor(
    name="country",
    version=1,
    label="Country",
    description="ISO 3166-1 alpha-2 code of the country the stored location lies in (GADM 4.1).",
    category="location",
    basis="external",
    value_type="text",
    unit=None,
    inputs=("location-areas",),
    cost="free",
    state="internal",
    location_derived=True,
    website_filter={"control": "select", "label": "Country"},
)
def country(x: DatasetInputs):
    x.lineage("location-areas")
    value = (x.location_areas or {}).get("country_code")
    if not value:
        raise NotApplicable("the location is in no country (at sea or in Antarctica)")
    return value


@descriptor(
    name="biome",
    version=1,
    label="Biome",
    description="RESOLVE Ecoregions 2017 biome at the stored location.",
    category="location",
    basis="external",
    value_type="text",
    unit=None,
    inputs=("location-areas",),
    cost="free",
    state="internal",
    location_derived=True,
    website_filter={"control": "select", "label": "Biome"},
)
def biome(x: DatasetInputs):
    x.lineage("location-areas")
    value = (x.location_areas or {}).get("biome")
    if not value:
        raise NotApplicable("no biome at the location (rock and ice, or offshore)")
    return value
