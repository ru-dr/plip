"""What run.py and app/run_app.py share: spread, the --merge flag and writing results."""
import json
import statistics


def spread_pct(values):
    return (max(values) - min(values)) / statistics.median(values) * 100


def add_merge_flag(parser):
    parser.add_argument("--merge", action="store_true",
                        help="keep the other rows of an existing output file; the rerun is dated per language")


def merge_rows(old, new, key, order):
    """Rows of `old` with those of `new` replaced or added, sorted by `order`."""
    return sorted({key(r): r for r in old["results"] + new["results"]}.values(), key=order)


def write_results(path, doc, merge=None):
    """Writes `doc`, or `merge(existing, doc)` when a merge function is given."""
    if merge:
        with open(path) as f:
            doc = merge(json.load(f), doc)
    with open(path, "w") as f:
        json.dump(doc, f, indent=2)
