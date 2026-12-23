"""Distance from noisy phone GPS."""
from math import asin, cos, radians, sin, sqrt

MAX_ACCURACY_M = 50  # ignore readings vaguer than this
MIN_STEP_M = 10  # a parked phone wanders a few metres
MAX_SPEED_MPS = 55  # about 200 km/h: a faster hop is a GPS jump


def metres(lat1, lng1, lat2, lng2):
    lat1, lng1, lat2, lng2 = map(radians, (lat1, lng1, lat2, lng2))
    a = sin((lat2 - lat1) / 2) ** 2 + cos(lat1) * cos(lat2) * sin((lng2 - lng1) / 2) ** 2
    return 2 * 6371008.8 * asin(sqrt(a))


def path_length(points):
    """Metres travelled over time-ordered (recorded_at, lat, lng, accuracy) rows."""
    total, last = 0.0, None
    for at, lat, lng, accuracy in points:
        if accuracy is not None and accuracy > MAX_ACCURACY_M:
            continue
        if last is None:
            last = (at, lat, lng)
            continue
        step = metres(last[1], last[2], lat, lng)
        seconds = (at - last[0]).total_seconds()
        if step < MIN_STEP_M or seconds <= 0 or step / seconds > MAX_SPEED_MPS:
            continue
        total += step
        last = (at, lat, lng)
    return round(total)
