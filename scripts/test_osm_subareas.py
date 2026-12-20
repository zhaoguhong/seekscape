"""Synthetic administrative boundaries, independent of the local extract."""
import unittest

from shapely import box

from osm_subareas import Subareas


class SubareaTest(unittest.TestCase):
    def setUp(self):
        self.relations = {
            1: dict(name='甲市', children=[3, 4]), 2: dict(name='乙市', children=[5]),
            3: dict(name='信義區', parent=1), 4: dict(name='中正區', parent=1),
            5: dict(name='信義區', parent=2),
        }
        self.shapes = {1: box(0, 0, 2, 1), 2: box(2, 0, 3, 1), 3: box(0, 0, 1, 1),
                       4: box(1, 0, 2, 1), 5: box(2, 0, 3, 1)}
        self.point = dict(scope='spot', city_zh='甲市', longitude=0.5, latitude=0.5,
                          coordinate_source='openstreetmap')

    def match(self, **patch):
        return Subareas(self.relations, self.shapes).match({**self.point, **patch})

    def test_requires_a_unique_existing_parent_and_direct_child(self):
        self.assertEqual(self.match(), 3)
        self.assertEqual(self.match(city_zh='乙市', longitude=2.5, scope='site'), 5)
        self.assertEqual(self.match(city_zh='乙市'), 'outside-parent')
        self.assertEqual(self.match(city_zh=''), 'unknown-parent')
        self.relations[3]['parent'] = 2
        self.assertEqual(self.match(), 'different-parent')

    def test_edges_gaps_overlaps_and_incomplete_boundaries_are_held(self):
        self.assertEqual(self.match(longitude=1), 'ambiguous')
        self.assertEqual(self.match(longitude=0.99995), 'near-boundary')
        self.shapes[4] = box(0.4, 0, 2, 1)
        self.assertEqual(self.match(), 'ambiguous')
        self.shapes[4] = box(1.4, 0, 2, 1)
        self.assertEqual(self.match(longitude=1.1), 'no-child')
        del self.shapes[4]
        self.assertEqual(self.match(), 'incomplete-boundary')

    def test_keeps_prior_fields_and_skips_unverified_positions_and_trails(self):
        self.assertEqual(self.match(district_zh='已核区'), 'existing-district')
        self.assertEqual(self.match(district_zh='信义区', district_osm_id=3), 3)
        self.assertEqual(self.match(scope='trail'), 'not-point-scope')
        self.assertEqual(self.match(coordinate_status='unverified'), 'unknown-position')
        self.assertEqual(self.match(latitude=None), 'unknown-position')
        self.assertEqual(self.match(longitude=float('nan')), 'unknown-position')
