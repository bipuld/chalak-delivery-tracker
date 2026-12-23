"""The two small linear models in ml.py, trained in plain Python.

With a handful of inputs and a few thousand rows this takes a moment, gives the
same answers as scikit-learn, and needs no compiled files, which locked-down
Windows computers often block.
"""
from math import exp, log, sqrt


def _solve(a, b):
    """Solve a x = b by elimination, for a small square matrix."""
    n = len(b)
    m = [row[:] + [v] for row, v in zip(a, b)]
    for i in range(n):
        p = max(range(i, n), key=lambda r: abs(m[r][i]))
        m[i], m[p] = m[p], m[i]
        for r in range(i + 1, n):
            f = m[r][i] / m[i][i]
            for c in range(i, n + 1):
                m[r][c] -= f * m[i][c]
    x = [0.0] * n
    for i in reversed(range(n)):
        x[i] = (m[i][n] - sum(m[i][c] * x[c] for c in range(i + 1, n))) / m[i][i]
    return x


def _scaled(rows):
    """Give every input the same weight: mean 0 and spread 1."""
    n = len(rows)
    means = [sum(col) / n for col in zip(*rows)]
    spreads = [sqrt(sum((v - m) ** 2 for v in col) / n) or 1.0 for col, m in zip(zip(*rows), means)]
    return [[(v - m) / s for v, m, s in zip(r, means, spreads)] for r in rows], means, spreads


def _model(weights, intercept, means, spreads):
    coef = [w / s for w, s in zip(weights, spreads)]
    return {"coef": coef, "intercept": intercept - sum(c * m for c, m in zip(coef, means)), "mean": means}


def score(model, row):
    return model["intercept"] + sum(c * x for c, x in zip(model["coef"], row))


def chance(model, row):
    s = max(-30.0, min(30.0, score(model, row)))
    return 1 / (1 + exp(-s))


def fit_ridge(rows, targets, penalty=1.0):
    """Predicts a number, such as minutes."""
    x, means, spreads = _scaled(rows)
    k, middle = len(means), sum(targets) / len(targets)
    a = [[sum(r[i] * r[j] for r in x) + (penalty if i == j else 0) for j in range(k)] for i in range(k)]
    b = [sum(r[i] * (t - middle) for r, t in zip(x, targets)) for i in range(k)]
    return _model(_solve(a, b), middle, means, spreads)


def fit_logistic(rows, labels, penalty=1.0):
    """Predicts a chance between 0 and 1. Newton's method."""
    scaled, means, spreads = _scaled(rows)
    x = [r + [1.0] for r in scaled]  # the last weight is the intercept
    k = len(means) + 1
    usual = sum(labels) / len(labels)
    w = [0.0] * (k - 1) + [log(usual / (1 - usual))]
    ridge = [penalty] * (k - 1) + [0.0]
    for _ in range(50):
        p = [1 / (1 + exp(-max(-30.0, min(30.0, sum(a * b for a, b in zip(w, r)))))) for r in x]
        gradient = [sum((q - y) * r[i] for q, y, r in zip(p, labels, x)) + ridge[i] * w[i] for i in range(k)]
        curve = [
            [sum(q * (1 - q) * r[i] * r[j] for q, r in zip(p, x)) + (ridge[i] + 1e-9 if i == j else 0) for j in range(k)]
            for i in range(k)
        ]
        step = _solve(curve, gradient)
        w = [a - b for a, b in zip(w, step)]
        if max(map(abs, step)) < 1e-8:
            break
    return _model(w[:-1], w[-1], means, spreads)


def log_loss(labels, chances):
    return -sum(log(max(p if y else 1 - p, 1e-15)) for y, p in zip(labels, chances)) / len(labels)


def auc(labels, chances):
    """How often a failure gets a higher chance than a success. 0.5 is guessing."""
    bad = [p for y, p in zip(labels, chances) if y]
    good = [p for y, p in zip(labels, chances) if not y]
    return sum((b > g) + 0.5 * (b == g) for b in bad for g in good) / (len(bad) * len(good))
