from analog.grid_heights import decode_height, encode_height, estimate_height


def test_encoding_round_trip():
    assert encode_height(0) == 0 and decode_height(0) == 0
    for h in (3.3, 6.6, 9.9, 33.0, 99.0, 100.0):
        assert abs(decode_height(encode_height(h)) - h) <= 0.25
    for h in (120.0, 180.0, 250.0):
        assert abs(decode_height(encode_height(h)) - h) <= 1.4
    assert encode_height(1000) == 255


def test_estimate_scales_with_footprint_and_rounds_to_storeys():
    assert estimate_height(0, 100, 100) == 0
    assert estimate_height(float("nan"), 100, 100) == 0
    assert estimate_height(9.0, 100, 100) == 9.9  # 3 storeys
    assert estimate_height(9.0, 1600, 100) == round(round(9.0 * 1.5 / 3.3) * 3.3, 1)  # capped at 1.5x
    assert estimate_height(9.0, 1, 100) == round(round(9.0 * 0.7 / 3.3) * 3.3, 1)  # floored at 0.7x
    assert estimate_height(1.0, 100, 100) == 3.3  # never below one storey
    assert estimate_height(400, 100, 100) <= 251
