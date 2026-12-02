"""Materials of the hall dressing kit: the hall's library and bake-source recipes plus the few this kit adds."""
import os
import sys

sys.path.insert(0, os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), 'p4-hall'))
import hallmat  # noqa: E402

hallmat.RECIPES.update({
    'urethane_grey': dict(edge=(0.2, 0.205, 0.215), width=0.004, grain=90, amt=0.3, scuff=(0.1, 0.102, 0.108)),
    'nylon_white': dict(edge=(0.62, 0.62, 0.6), width=0.003, grain=200, amt=0.12, scuff=(0.42, 0.42, 0.4)),
})
library, source = hallmat.library, hallmat.source
