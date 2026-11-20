"""Supplement named public rest pavilions; apply the same rule nationwide."""
import json
import importlib.util
import re

import osmium

spec = importlib.util.spec_from_file_location('osm_importer', __file__.replace('extract-pavilions.py', 'extract-osm.py'))
core = importlib.util.module_from_spec(spec)
spec.loader.exec_module(core)


def extract_pavilions(identifier):
    original_classify = core.classify

    def classify(tags):
        name = core.name_of(tags)
        if tags.get('amenity') != 'shelter' or tags.get('shelter_type') == 'public_transport':
            return None
        if not re.search(r'亭|pavilion|gazebo', name, re.I):
            return None
        if name in {'凉亭', '涼亭', '休息亭', '休憩亭', '观景亭', '觀景亭', '木制凉亭', '木製涼亭', '无座凉亭', '无顶凉亭', '高处木制凉亭'}:
            return None
        if tags.get('access') in {'no', 'private', 'military'} or tags.get('foot') == 'no':
            return None
        return ('culture', 'pavilion', 'spot')

    source = core.CACHE / f'{identifier}.osm.pbf'
    subset = core.CACHE / f'{identifier}-pavilions.osm.pbf'
    if not subset.exists() or subset.stat().st_mtime < source.stat().st_mtime:
        with osmium.BackReferenceWriter(subset, source, overwrite=True) as writer:
            for obj in osmium.FileProcessor(source).with_filter(osmium.filter.TagFilter(('amenity', 'shelter'))).with_filter(osmium.filter.KeyFilter('name', 'name:zh', 'name:en')):
                if classify(dict(obj.tags)):
                    writer.add(obj)
    output = core.CACHE / f'{identifier}-candidates.json'
    primary = json.loads(output.read_text())
    supplement_output = core.CACHE / f'{identifier}-pavilion-candidates.json'
    core.classify = classify
    try:
        core.extract(identifier, False, subset_override=subset, output_override=supplement_output)
    finally:
        core.classify = original_classify
    supplement = json.loads(supplement_output.read_text())
    by_id = {p['id']: p for p in primary['places']}
    for p in supplement['places']:
        if p['id'] not in by_id:
            by_id[p['id']] = p
    primary['places'] = list(by_id.values())
    primary['pavilionSupplement'] = len(supplement['places'])
    output.write_text(json.dumps(primary, ensure_ascii=False, separators=(',', ':')))
    print(f'{identifier}: pavilion supplement {len(supplement["places"])}; combined {len(by_id)}', flush=True)

if __name__ == '__main__':
    for identifier in ('zhejiang', 'china', 'taiwan'):
        extract_pavilions(identifier)
