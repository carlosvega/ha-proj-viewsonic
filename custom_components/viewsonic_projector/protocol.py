"""Documented V1.5 wire commands; model support must be verified."""
def write(group, code, value):
    body = bytes([0x14,0,4,0,0x34,group,code,value])
    return b'\x06'+body+bytes([sum(body)%256])

def query(group, code):
    body = bytes([0x14,0,5,0,0x34,0,0,group,code])
    return b'\x07'+body+bytes([sum(body)%256])

def decode(response, size=1, signed=False):
    if not response or len(response)!=8+size:
        return None
    if response[:3]!=b'\x05\x14\x00' or response[3]!=size+2 or response[4:7]!=b'\x00\x00\x00':
        return None
    if sum(response[1:-1])%256 != response[-1]:
        return None
    return int.from_bytes(response[7:-1], 'little', signed=signed)

# Read and write mappings differ for HDR.
MODES = {
    "Lamp mode": (0x11,0x10,{"Normal":0,"Eco":1,"Dynamic Eco":2,"SuperEco":3}),
    "Picture mode": (0x12,0x0B,{"Brightest":0,"Movie":1,"Standard":4,"Gaming":18,"Sports":17,"User1":24,"User2":25}),
    "Aspect ratio": (0x12,0x04,{"Auto":0,"4:3":2,"16:9":3,"16:10":4,"Native":9}),
    "Color temperature": (0x12,0x08,{"Warm":0,"Normal":1,"Neutral":2,"Cool":3}),
    "HDR": (0x12,0x39,{"Auto":0,"SDR":1}),
}
LEVELS = {"Brightness":(0x12,3,2,False),"Contrast":(0x12,2,2,True),"Sharpness":(0x12,14,2,False),"Vertical keystone":(0x12,10,1,True),"Horizontal keystone":(0x11,49,1,True)}
KEYS = {"menu":15,"exit":19,"up":11,"down":12,"left":13,"right":14,"source":4,"enter":21,"auto":8,"return":39}

# Diagnostic read commands (ViewSonic RS-232/LAN V1.5).
DIAGNOSTICS = {
    "Lamp usage": (0x15, 0x0A, 900),
    "Operating temperature": (0x15, 0x03, 60),
    "Firmware version": (0x11, 0x1A, 3600),
}

def diagnostic_payload(response):
    """Validate a data response without assuming a fixed payload size."""
    if not response or len(response) < 9:
        return None
    if response[0] != 5 or response[1:3] != b'\x14\x00' or response[4:7] != b'\x00\x00\x00':
        return None
    if response[3] != len(response) - 6:
        return None
    if sum(response[1:-1]) % 256 != response[-1]:
        return None
    return response[7:-1]

def decode_diagnostic(name, response):
    payload = diagnostic_payload(response)
    if payload is None:
        return None
    if name == "Firmware version":
        # PX749-4K hardware-confirmed mapping; do not extrapolate.
        if payload == bytes.fromhex("01 00 07 39"):
            return "v1.01"
        # Some firmware returns numeric version components, not ASCII.
        # Preserve ambiguous encodings as hex rather than invent a version.
        ascii_value = payload.rstrip(b'\x00')
        if ascii_value and all(32 <= x <= 126 for x in ascii_value):
            return ascii_value.decode("ascii")
        return "hex:" + payload.hex(" ")
    # V1.5 page 27, note 1: the first four payload bytes encode tenths of a degree.
    if name == "Operating temperature" and len(payload) == 8:
        payload = payload[:4]
    if len(payload) != 4:
        return None
    value = int.from_bytes(payload, "little")
    if name == "Lamp usage":
        return value
    if name == "Operating temperature":
        return value / 10
    return None

# PX749-4K user guide: brightness 0–100, contrast -50–50,
# sharpness 0–31, H/V keystone -40–40.
LEVEL_RANGES = {
    "Brightness": (0, 100), "Contrast": (-50, 50),
    "Sharpness": (0, 31), "Vertical keystone": (-40, 40),
    "Horizontal keystone": (-40, 40),
}
ACK = bytes.fromhex("03 14 00 00 00 14")
REJECTED = bytes.fromhex("00 14 00 00 00 14")

async def adjust_level(name, target, send, progress, pause):
    """Read, adjust in bounded chunks, and verify; never retry uncertain writes."""
    low, high = LEVEL_RANGES[name]
    if type(target) is not int or not low <= target <= high:
        raise ValueError(f"{name}: invalid target {target}")
    group, code, size, signed = LEVELS[name]
    async def read():
        value = decode(await send(query(group, code)), size, signed)
        if value is None or not low <= value <= high:
            raise ValueError(f"{name}: no valid readback")
        progress(value)
        return value
    actual = await read()
    remaining = high - low
    while actual != target:
        direction = 1 if target > actual else 0
        count = min(5, abs(target - actual), remaining)
        if not count:
            raise ValueError(f"{name}: adjustment limit reached")
        for _ in range(count):
            response = await send(write(group, code, direction))
            if response != ACK:
                raise ValueError(f"{name}: command rejected or unconfirmed; read again before retry")
            remaining -= 1
            await pause(0.1)
        previous = actual
        actual = await read()
        if actual == target:
            return actual
        if (direction and actual <= previous) or (not direction and actual >= previous):
            raise ValueError(f"{name}: acknowledged commands did not change value")
        if (direction and actual > target) or (not direction and actual < target):
            raise ValueError(f"{name}: target crossed; check step size")
    return actual
