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

    def test_diagnostic_queries(self):
        for name, expected in {
            "Lamp usage": "07 14 00 05 00 34 00 00 15 0a 6c",
            "Operating temperature": "07 14 00 05 00 34 00 00 15 03 65",
            "Firmware version": "07 14 00 05 00 34 00 00 11 1a 78",
        }.items():
            group, code, _ = p.DIAGNOSTICS[name]
            self.assertEqual(p.query(group, code), bytes.fromhex(expected))

    def test_diagnostic_responses(self):
        def frame(payload):
            body = bytes([0x14,0,len(payload)+2,0,0,0]) + payload
            return bytes([5]) + body + bytes([sum(body)%256])
        hours = frame((3000).to_bytes(4,"little"))
        self.assertEqual(p.decode_diagnostic("Lamp usage", hours), 3000)
        self.assertEqual(p.decode_diagnostic("Operating temperature", frame((297).to_bytes(4,"little"))),29.7)
        self.assertEqual(p.decode_diagnostic("Firmware version",frame(b"1.02")), "1.02")
        self.assertEqual(p.decode_diagnostic("Firmware version",frame(bytes([1,2]))), "hex:01 02")
        self.assertIsNone(p.decode_diagnostic("Lamp usage",hours[:-1]))
        self.assertIsNone(p.decode_diagnostic("Lamp usage",hours[:-1]+bytes([hours[-1]^1])))
        self.assertIsNone(p.decode_diagnostic("Lamp usage",frame(b"1")))
        self.assertIsNone(p.decode_diagnostic("Operating temperature",None))

    def test_px749_hardware_responses(self):
        for raw, expected in [
            ("05 14 00 0a 00 00 00 11 01 00 00 00 00 00 00 30",27.3),
            ("05 14 00 0a 00 00 00 0b 01 00 00 00 00 00 00 2a",26.7),
            ("05 14 00 0a 00 00 00 0f 01 00 00 00 00 00 00 2e",27.1),
        ]:
            self.assertEqual(p.decode_diagnostic("Operating temperature",bytes.fromhex(raw)),expected)
        self.assertEqual(p.decode(bytes.fromhex("05 14 00 03 00 00 00 e8 ff"),1,True),-24)
        self.assertEqual(p.decode(bytes.fromhex("05 14 00 03 00 00 00 12 29")),18)
        self.assertIsNone(p.decode(bytes.fromhex("00 14 00 00 00 14")))

class AdjustmentTests(unittest.IsolatedAsyncioTestCase):
    async def test_grouped_target(self):
        actual = 48
        packets = []
        seen = []
        async def send(packet):
            nonlocal actual
            packets.append(packet)
            if packet == p.query(0x12, 3):
                body = bytes([0x14,0,4,0,0,0,actual,0])
                return bytes([5])+body+bytes([sum(body)%256])
            actual += 1 if packet == p.write(0x12, 3, 1) else -1
            return p.ACK
        async def pause(_):
            pass
        self.assertEqual(await p.adjust_level("Brightness", 55, send, seen.append, pause), 55)
        self.assertEqual(seen, [48,53,55])
        self.assertEqual(packets.count(p.write(0x12,3,1)),7)
        self.assertEqual(await p.adjust_level("Brightness", 55, send, seen.append, pause),55)
        self.assertEqual(packets.count(p.write(0x12,3,1)),7)

    async def test_rejection_does_not_repeat(self):
        packets = []
        async def send(packet):
            packets.append(packet)
            if packet == p.query(0x12,3):
                return bytes.fromhex("05 14 00 04 00 00 00 32 00 4a")
            return p.REJECTED
        async def pause(_):
            pass
        with self.assertRaisesRegex(ValueError,"rejected"):
            await p.adjust_level("Brightness", 55, send, lambda _:None, pause)
        self.assertEqual(len(packets),2)
        with self.assertRaises(ValueError):
            await p.adjust_level("Brightness",101,send,lambda _:None,pause)
        self.assertEqual(len(packets),2)

    async def test_no_progress_and_timeout(self):
        for response, error in [(p.ACK, "did not change"), (None, "unconfirmed")]:
            packets = []
            async def send(packet):
                packets.append(packet)
                if packet == p.query(0x12,3):
                    return bytes.fromhex("05 14 00 04 00 00 00 32 00 4a")
                return response
            async def pause(_):
                pass
            with self.assertRaisesRegex(ValueError,error):
                await p.adjust_level("Brightness",55,send,lambda _:None,pause)
            self.assertEqual(len(packets), 7 if response == p.ACK else 2)

    def test_confirmed_firmware(self):
        payload = bytes.fromhex("01 00 07 39")
        body = bytes([0x14,0,6,0,0,0])+payload
        self.assertEqual(p.decode_diagnostic("Firmware version",bytes([5])+body+bytes([sum(body)%256])),"v1.01")

if __name__ == "__main__":
    unittest.main()
