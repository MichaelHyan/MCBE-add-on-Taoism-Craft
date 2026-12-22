import ctypes, time, random
from ctypes import wintypes

user32 = ctypes.WinDLL('user32', use_last_error=True)

MOUSEEVENTF_RIGHTDOWN = 0x0008
MOUSEEVENTF_RIGHTUP = 0x0010


class MOUSEINPUT(ctypes.Structure):
    _fields_ = [("dx", wintypes.LONG), ("dy", wintypes.LONG),
                ("mouseData", wintypes.DWORD), ("dwFlags", wintypes.DWORD),
                ("time", wintypes.DWORD), ("dwExtraInfo", ctypes.POINTER(ctypes.c_ulong))]


class _INPUTunion(ctypes.Union):
    _fields_ = [("mi", MOUSEINPUT)]


class INPUT(ctypes.Structure):
    _anonymous_ = ("u",)
    _fields_ = [("type", wintypes.DWORD), ("u", _INPUTunion)]


def right_click():
    for flag in (MOUSEEVENTF_RIGHTDOWN, MOUSEEVENTF_RIGHTUP):
        inp = INPUT(type=0)
        inp.mi = MOUSEINPUT(0, 0, 0, flag, 0, None)
        user32.SendInput(1, ctypes.byref(inp), ctypes.sizeof(INPUT))
        time.sleep(0.03)


EnumWindowsProc = ctypes.WINFUNCTYPE(wintypes.BOOL, wintypes.HWND, wintypes.LPARAM)


def find_mc(keyword="Minecraft"):
    hs = []

    def cb(hwnd, _):
        if user32.IsWindowVisible(hwnd):
            n = user32.GetWindowTextLengthW(hwnd)
            if n:
                buf = ctypes.create_unicode_buffer(n + 1)
                user32.GetWindowTextW(hwnd, buf, n + 1)
                if keyword.lower() in buf.value.lower():
                    hs.append(hwnd)
        return True

    user32.EnumWindows(EnumWindowsProc(cb), 0)
    return hs


def ensure_foreground():
    hs = find_mc()          # 标题关键字按你的窗口实际名字改
    if not hs:
        return False
    hwnd = hs[0]
    if user32.GetForegroundWindow() != hwnd:
        user32.ShowWindow(hwnd, 9)      # SW_RESTORE
        user32.SetForegroundWindow(hwnd)
        time.sleep(0.2)
    return user32.GetForegroundWindow() == hwnd


if __name__ == "__main__":
    print("10 秒后开始，请切到游戏窗口...")
    time.sleep(10)
    for i in range(2400 * 8):
        if ensure_foreground():
            right_click()
        else:
            print(f"[{i}] 游戏窗口不在前台，跳过")
        time.sleep(1.1)