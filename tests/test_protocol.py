import importlib.util
from pathlib import Path
import unittest

spec = importlib.util.spec_from_file_location("protocol", Path(__file__).resolve().parents[1]/"custom_components/viewsonic_projector/protocol.py")
p = importlib.util.module_from_spec(spec)
spec.loader.exec_module(p)

class ProtocolTests(unittest.TestCase):
    def test_write_vectors(self):
        for args, expected in [
            ((0x11,0x10,1),"06 14 00 04 00 34 11 10 01 6e"),
            ((0x12,3,1),"06 14 00 04 00 34 12 03 01 62"),
            ((2,4,15),"06 14 00 04 00 34 02 04 0f 61"),
            ((0x12,9,0),"06 14 00 04 00 34 12 09 00 67"),
        ]:
            with self.subTest(args=args):
                self.assertEqual(p.write(*args),bytes.fromhex(expected))

    def test_query_vectors(self):
        self.assertEqual(p.query(0x12,3),bytes.fromhex("07 14 00 05 00 34 00 00 12 03 62"))
        self.assertEqual(p.query(0x11,0x10),bytes.fromhex("07 14 00 05 00 34 00 00 11 10 6e"))

    def test_decode(self):
        self.assertEqual(p.decode(bytes.fromhex("05 14 00 03 00 00 00 01 18")),1)
        self.assertEqual(p.decode(bytes.fromhex("05 14 00 04 00 00 00 32 00 4a"),2),50)
        self.assertIsNone(p.decode(bytes.fromhex("03 14 00 00 00 14")))
        self.assertIsNone(p.decode(bytes.fromhex("05 14 00 03 00 00 00 01 19")))
        self.assertIsNone(p.decode(None))
        self.assertIsNone(p.decode(b""))

    def test_all_commands_checksum(self):
        for group,code,mapping in p.MODES.values():
            for value in mapping.values():
                packet=p.write(group,code,value)
                self.assertEqual(packet[-1],sum(packet[1:-1])%256)

if __name__ == "__main__":
    unittest.main()
