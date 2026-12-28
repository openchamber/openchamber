using System;
using System.Collections.Generic;
using System.Collections.Specialized;
using System.Diagnostics;
using System.Drawing;
using System.Drawing.Imaging;
using System.IO;
using System.Linq;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading;
using System.Web.Script.Serialization;
using System.Windows.Automation;
using System.Windows.Forms;
using Request = System.Collections.Generic.Dictionary<string, object>;

static class Drive {
  [StructLayout(LayoutKind.Sequential)] struct Spot { public int X, Y; }
  [StructLayout(LayoutKind.Sequential)] struct Edges { public int Left, Top, Right, Bottom; }
  delegate bool Visit(IntPtr window, IntPtr data);
  [DllImport("user32.dll")] static extern bool SetProcessDpiAwarenessContext(IntPtr context);
  [DllImport("user32.dll")] static extern bool EnumWindows(Visit visit, IntPtr data);
  [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr window, out int process);
  [DllImport("kernel32.dll")] static extern uint GetCurrentThreadId();
  [DllImport("user32.dll")] static extern bool IsIconic(IntPtr window);
  [DllImport("user32.dll")] static extern IntPtr GetForegroundWindow();
  [DllImport("user32.dll")] static extern bool SetForegroundWindow(IntPtr window);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern int GetWindowText(IntPtr window, StringBuilder text, int size);
  [DllImport("user32.dll")] static extern bool GetWindowRect(IntPtr window, out Edges edges);
  [DllImport("user32.dll")] static extern bool PrintWindow(IntPtr window, IntPtr canvas, uint flags);
  [DllImport("user32.dll")] static extern bool ScreenToClient(IntPtr window, ref Spot spot);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern bool PostMessage(IntPtr window, uint message, IntPtr first, IntPtr second);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern IntPtr SendMessage(IntPtr window, uint message, IntPtr first, IntPtr second);
  [DllImport("user32.dll")] static extern bool AttachThreadInput(uint from, uint to, bool attach);
  [DllImport("user32.dll")] static extern bool GetKeyboardState(byte[] keys);
  [DllImport("user32.dll")] static extern bool SetKeyboardState(byte[] keys);
  [DllImport("user32.dll")] static extern uint MapVirtualKey(uint code, uint kind);
  [DllImport("user32.dll", SetLastError = true)] static extern bool RegisterHotKey(IntPtr window, int id, uint modifiers, uint code);
  [DllImport("user32.dll")] static extern bool UnregisterHotKey(IntPtr window, int id);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern int GetClassName(IntPtr window, StringBuilder name, int size);
  [DllImport("user32.dll")] static extern int GetMenuItemCount(IntPtr menu);
  [DllImport("user32.dll")] static extern int GetWindowLong(IntPtr window, int index);
  [DllImport("user32.dll")] static extern IntPtr GetSubMenu(IntPtr menu, int at);
  [DllImport("user32.dll")] static extern uint GetMenuState(IntPtr menu, uint at, uint flags);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern int GetMenuString(IntPtr menu, uint at, StringBuilder text, int size, uint flags);

  static readonly JavaScriptSerializer Json = new JavaScriptSerializer { MaxJsonLength = int.MaxValue };
  static readonly Dictionary<string, int> Modifiers = new Dictionary<string, int> { { "cmd", 0x11 }, { "ctrl", 0x11 }, { "shift", 0x10 }, { "alt", 0x12 } };
  static readonly Dictionary<string, int> Named = new Dictionary<string, int> { { "\r", 0x0D }, { "\u001b", 0x1B }, { "\t", 0x09 }, { "\u007f", 0x08 }, { ",", 0xBC } };
  static readonly HashSet<IntPtr> Seen = new HashSet<IntPtr>();
  static Process app;
  static IntPtr key;
  static IntPtr main;
  static DataObject kept;

  [STAThread] static void Main(string[] words) {
    SetProcessDpiAwarenessContext(new IntPtr(-4));
    var folder = words[0];
    var launch = (Request)Json.DeserializeObject(File.ReadAllText(Path.Combine(folder, "launch.json")));
    using (var log = new StreamWriter((string)launch["log"], true) { AutoFlush = true }) {
      try { Start(launch, log); } catch (Exception error) { log.WriteLine("[drive] " + error); return; }
      for (var number = 1; ; number++) {
        var request = Path.Combine(folder, number + ".json");
        while (!File.Exists(request)) {
          if (app.HasExited) { log.WriteLine("[drive] the app exited with " + app.ExitCode); Restore(); return; }
          Thread.Sleep(25);
        }
        string answer;
        try {
          answer = Json.Serialize(new { ok = true, value = Run((Request)Json.DeserializeObject(Read(request))) });
        } catch (Exception error) {
          log.WriteLine("[drive] " + error);
          answer = Json.Serialize(new { ok = false, error = error.Message });
        }
        var partial = Path.Combine(folder, number + ".partial");
        File.WriteAllText(partial, answer);
        File.Move(partial, Path.Combine(folder, number + ".out.json"));
      }
    }
  }

  static T Tried<T, Failure>(Func<T> work) where Failure : Exception {
    for (var attempt = 1; ; attempt++) {
      try { return work(); } catch (Failure) { if (attempt == 20) throw; }
      Thread.Sleep(50);
    }
  }

  static string Read(string file) { return Tried<string, IOException>(() => File.ReadAllText(file)); }

  static void Start(Request launch, StreamWriter log) {
    var file = (string)launch["file"];
    var start = new ProcessStartInfo(file) { UseShellExecute = false, WorkingDirectory = Path.GetDirectoryName(file), RedirectStandardOutput = true, RedirectStandardError = true };
    foreach (var each in (Request)launch["environment"]) start.EnvironmentVariables[each.Key] = (string)each.Value;
    app = Process.Start(start);
    DataReceivedEventHandler write = (sender, line) => { if (line.Data != null) lock (log) log.WriteLine(line.Data); };
    app.OutputDataReceived += write;
    app.ErrorDataReceived += write;
    app.BeginOutputReadLine();
    app.BeginErrorReadLine();
    while (Windows().Count == 0 && !app.HasExited) Thread.Sleep(50);
  }

  static object Run(Request request) {
    switch ((string)request["do"]) {
      case "state": return State();
      case "tree": return Tried<object[], ElementNotAvailableException>(() => Shown().SelectMany(Tree).ToArray());
      case "activate": Front(Key()); return true;
      case "click": return Click(request);
      case "page": return Page(request);
      case "wheel": return Wheel(request);
      case "type":
        foreach (var letter in (string)request["text"]) Letter(letter);
        return null;
      case "strike":
        foreach (var letter in (string)request["text"]) Strike(letter);
        return null;
      case "key": return Press((string)request["characters"], List(request, "modifiers"));
      case "menu": return Menu(request);
      case "tray": return Tray(request);
      case "hotkey": return HotKey((string)request["characters"], List(request, "modifiers"));
      case "picture": return Picture(Window(request));
      case "clipboard": return Board(List(request, "words"));
      default: throw new Exception("Not possible on Windows: " + request["do"]);
    }
  }

  static string[] List(Request request, string name) {
    object found;
    return request.TryGetValue(name, out found) && found != null ? ((object[])found).Cast<string>().ToArray() : new string[0];
  }

  static List<IntPtr> Shown() {
    var found = new List<IntPtr>();
    EnumWindows((window, data) => {
      int process;
      GetWindowThreadProcessId(window, out process);
      if (process == app.Id && IsWindowVisible(window)) found.Add(window);
      return true;
    }, IntPtr.Zero);
    return found;
  }

  static string Text(IntPtr window) {
    var text = new StringBuilder(400);
    GetWindowText(window, text, text.Capacity);
    return text.ToString();
  }

  static List<IntPtr> Windows() {
    var found = Shown().Where(window => Text(window) != "").ToList();
    foreach (var window in found.Where(Seen.Add).ToArray()) {
      if (main == IntPtr.Zero) main = window;
      key = window;
    }
    return found;
  }

  static IntPtr Key() {
    var windows = Windows();
    if (windows.Count == 0) throw new Exception("No window has the keyboard");
    return windows.Contains(key) ? key : windows[0];
  }

  static IntPtr Window(Request request) {
    object number;
    if (!request.TryGetValue("window", out number) || number == null) return Key();
    var window = new IntPtr(Convert.ToInt64(number));
    if (!Shown().Contains(window)) throw new Exception("No window " + number);
    return window;
  }

  static int[] Frame(IntPtr window) {
    Edges edges;
    GetWindowRect(window, out edges);
    return new[] { edges.Left, edges.Top, edges.Right - edges.Left, edges.Bottom - edges.Top };
  }

  static object State() {
    var windows = Windows();
    return new {
      pid = app.Id,
      active = windows.Contains(GetForegroundWindow()),
      windows = windows.Select(window => new { number = window.ToInt64(), title = Text(window), frame = Frame(window), key = window == Key(), minimized = IsIconic(window), onTop = (GetWindowLong(window, -20) & 8) != 0 }).ToArray(),
    };
  }

  static IEnumerable<object> Tree(IntPtr window) {
    var cache = new CacheRequest();
    foreach (var each in new[] { AutomationElement.NameProperty, AutomationElement.AutomationIdProperty, AutomationElement.ControlTypeProperty, AutomationElement.BoundingRectangleProperty, AutomationElement.IsEnabledProperty, AutomationElement.HasKeyboardFocusProperty, ValuePattern.ValueProperty }) cache.Add(each);
    AutomationElementCollection all;
    using (cache.Activate()) all = AutomationElement.FromHandle(window).FindAll(TreeScope.Subtree, Condition.TrueCondition);
    foreach (AutomationElement element in all) {
      var frame = element.Cached.BoundingRectangle;
      if (frame.IsEmpty) continue;
      yield return new {
        role = Role(element.Cached.ControlType),
        label = element.Cached.Name,
        id = element.Cached.AutomationId,
        value = element.GetCachedPropertyValue(ValuePattern.ValueProperty, true) as string,
        enabled = element.Cached.IsEnabled, focused = element.Cached.HasKeyboardFocus,
        frame = new[] { frame.X, frame.Y, frame.Width, frame.Height },
        window = window.ToInt64(),
      };
    }
  }

  static string Role(ControlType type) {
    if (type == ControlType.Edit || type == ControlType.Document) return "AXTextArea";
    if (type == ControlType.Text) return "AXStaticText";
    return "AX" + type.ProgrammaticName.Replace("ControlType.", "");
  }

  static IntPtr Pair(int low, int high) { return new IntPtr((low & 0xffff) | (high << 16)); }

  static object Click(Request request) {
    var window = Window(request);
    if (Windows().Contains(window)) key = window;
    var spot = new Spot { X = Convert.ToInt32(request["x"]), Y = Convert.ToInt32(request["y"]) };
    var onScreen = Pair(spot.X, spot.Y);
    var part = (int)SendMessage(window, 0x84, IntPtr.Zero, onScreen);
    if (part == 8 || part == 9 || part == 20) {
      PostMessage(window, 0xA1, new IntPtr(part), onScreen);
      PostMessage(window, 0xA2, new IntPtr(part), onScreen);
      return null;
    }
    ScreenToClient(window, ref spot);
    var at = Pair(spot.X, spot.Y);
    object option;
    var right = request.TryGetValue("button", out option) && (string)option == "right";
    var phase = request.TryGetValue("phase", out option) ? (string)option : null;
    var count = request.TryGetValue("count", out option) ? Convert.ToInt32(option) : 1;
    for (var press = 1; press <= count; press++) {
      if (phase != "up") PostMessage(window, (uint)(right ? 0x204 : 0x201), new IntPtr(right ? 2 : 1), at);
      if (phase != "down") PostMessage(window, (uint)(right ? 0x205 : 0x202), IntPtr.Zero, at);
    }
    return null;
  }

  [DllImport("user32.dll")] static extern bool EnumChildWindows(IntPtr parent, Visit visit, IntPtr data);
  [DllImport("user32.dll")] static extern bool IsWindowVisible(IntPtr window);
  static object Page(Request request) {
    var pages = new List<IntPtr>();
    EnumChildWindows(Window(request), (window, data) => {
      var name = new StringBuilder(256);
      GetClassName(window, name, name.Capacity);
      if (name.ToString() == "Chrome_RenderWidgetHostHWND" && IsWindowVisible(window)) pages.Add(window);
      return true;
    }, IntPtr.Zero);
    if (pages.Count == 0) return false;
    PostMessage(pages[0], 0x201, new IntPtr(1), Pair(60, 60));
    PostMessage(pages[0], 0x202, IntPtr.Zero, Pair(60, 60));
    return true;
  }

  static object Wheel(Request request) {
    const int notch = 120, notchPixels = 48;
    var window = Window(request);
    var distance = Convert.ToDouble(request["dy"]);
    var at = Pair(Convert.ToInt32(request["x"]), Convert.ToInt32(request["y"]));
    for (var turn = 0; turn < Math.Ceiling(Math.Abs(distance) / notchPixels); turn++) {
      PostMessage(window, 0x20A, Pair(0, distance > 0 ? -notch : notch), at);
      Thread.Sleep(5);
    }
    return null;
  }

  [DllImport("user32.dll")] static extern short VkKeyScanEx(char letter, IntPtr layout);
  [DllImport("user32.dll")] static extern IntPtr GetKeyboardLayout(uint thread);
  [DllImport("user32.dll")] static extern int GetKeyboardLayoutList(int count, [Out] IntPtr[] list);
  static void Strike(char letter) {
    var window = Key();
    int process;
    var layout = GetKeyboardLayout(GetWindowThreadProcessId(window, out process));
    var wanted = letter >= 0x400 && letter < 0x500 ? 0x22 : 9;
    if ((layout.ToInt64() & 0x3ff) != wanted) {
      var all = new IntPtr[20];
      var count = GetKeyboardLayoutList(20, all);
      var other = all.Take(count).FirstOrDefault(each => (each.ToInt64() & 0x3ff) == wanted);
      if (other == IntPtr.Zero) throw new Exception("No keyboard for " + letter + " on this machine");
      PostMessage(window, 0x50, IntPtr.Zero, other);
      Thread.Sleep(200);
      layout = other;
    }
    var code = VkKeyScanEx(letter, layout) & 0xff;
    var scan = (int)MapVirtualKey((uint)code, 0) << 16;
    PostMessage(window, 0x100, new IntPtr(code), new IntPtr(1 | scan));
    Thread.Sleep(30);
    PostMessage(window, 0x101, new IntPtr(code), new IntPtr(unchecked((int)0xC0000001) | scan));
  }

  static void Letter(char letter) {
    PostMessage(Key(), 0x102, new IntPtr(letter), new IntPtr(1));
    Thread.Sleep(8);
  }

  static object Press(string characters, string[] modifiers) {
    int code;
    if (modifiers.Length == 0 && !char.IsControl(characters[0])) {
      foreach (var letter in characters) Letter(letter);
      return null;
    }
    if (!Named.TryGetValue(characters, out code)) {
      if (!char.IsLetterOrDigit(characters[0])) throw new Exception("No key code for " + characters);
      code = char.ToUpperInvariant(characters[0]);
    }
    var window = Key();
    var previous = modifiers.Length > 0 && Windows().Count > 1 ? Front(window) : IntPtr.Zero;
    int process;
    uint me = GetCurrentThreadId(), its = GetWindowThreadProcessId(window, out process);
    var before = new byte[256];
    var held = modifiers.Length > 0;
    if (held) {
      if (!AttachThreadInput(me, its, true)) throw new Exception("The keyboard of the window could not be joined");
      GetKeyboardState(before);
      var pressed = (byte[])before.Clone();
      foreach (var name in modifiers) pressed[Modifiers[name]] = 0x80;
      SetKeyboardState(pressed);
    }
    try {
      var scan = (int)MapVirtualKey((uint)code, 0) << 16;
      PostMessage(window, 0x100, new IntPtr(code), new IntPtr(1 | scan));
      Thread.Sleep(held ? 150 : 30);
      PostMessage(window, 0x101, new IntPtr(code), new IntPtr(unchecked((int)0xC0000001) | scan));
      if (held) Thread.Sleep(50);
    } finally {
      if (held) {
        SetKeyboardState(before);
        AttachThreadInput(me, its, false);
      }
    }
    if (previous != IntPtr.Zero) {
      Thread.Sleep(300);
      Raise(previous);
    }
    return null;
  }

  static void Raise(IntPtr window) {
    using (var lever = new Form { Text = "OpenChamber test driver", ShowInTaskbar = false, StartPosition = FormStartPosition.Manual, Location = new Point(-3000, -3000), Size = new Size(120, 40), WindowState = FormWindowState.Minimized }) {
      lever.Show();
      Application.DoEvents();
      lever.WindowState = FormWindowState.Normal;
      Application.DoEvents();
      SetForegroundWindow(window);
      Application.DoEvents();
    }
  }

  static IntPtr Front(IntPtr window) {
    var previous = GetForegroundWindow();
    if (previous == window) return IntPtr.Zero;
    Awaited(() => {
      if (GetForegroundWindow() == window) return "front";
      Raise(window);
      return null;
    }, "The window could not come to the front");
    Thread.Sleep(300);
    return previous;
  }

  static IntPtr[] Menus() {
    return Shown().Where(window => {
      var name = new StringBuilder(100);
      GetClassName(window, name, name.Capacity);
      return name.ToString() == "#32768";
    }).ToArray();
  }

  static T Awaited<T>(Func<T> look, string otherwise) where T : class {
    for (var attempt = 0; attempt < 60; attempt++) {
      var found = look();
      if (found != null) return found;
      Thread.Sleep(50);
    }
    throw new Exception(otherwise);
  }

  static AutomationElement Found(IntPtr window, ControlType type, Func<AutomationElement, bool> matches) {
    return Tried<AutomationElement, ElementNotAvailableException>(() => AutomationElement.FromHandle(window).FindAll(TreeScope.Subtree, new PropertyCondition(AutomationElement.ControlTypeProperty, type)).Cast<AutomationElement>().FirstOrDefault(matches));
  }

  static object Menu(Request request) {
    var window = Key();
    var button = Found(window, ControlType.Button, each => each.Current.AutomationId.EndsWith("-app-menu"));
    if (button == null) throw new Exception("The window has no app menu button");
    ((InvokePattern)button.GetCurrentPattern(InvokePattern.Pattern)).Invoke();
    var menu = SendMessage(Awaited(() => Menus().Any() ? Menus() : null, "The app menu did not open")[0], 0x1E1, IntPtr.Zero, IntPtr.Zero);
    return Choose(window, menu, List(request, "path"));
  }

  static void ToHosts(uint message, IntPtr first, IntPtr second) {
    EnumWindows((window, data) => {
      int process;
      GetWindowThreadProcessId(window, out process);
      var name = new StringBuilder(100);
      GetClassName(window, name, name.Capacity);
      if (process == app.Id && name.ToString() == "NshWindow") PostMessage(window, message, first, second);
      return true;
    }, IntPtr.Zero);
  }

  static object Tray(Request request) {
    ToHosts(0x8006, Pair(200, 200), Pair(0x7B, 1));
    var menu = SendMessage(Awaited(() => Menus().Any() ? Menus() : null, "The tray menu did not open")[0], 0x1E1, IntPtr.Zero, IntPtr.Zero);
    return Choose(main, menu, List(request, "path"));
  }

  static object HotKey(string characters, string[] modifiers) {
    var held = (modifiers.Contains("alt") ? 1 : 0) | (modifiers.Contains("cmd") || modifiers.Contains("ctrl") ? 2 : 0) | (modifiers.Contains("shift") ? 4 : 0);
    var code = (int)char.ToUpperInvariant(characters[0]);
    if (RegisterHotKey(IntPtr.Zero, 1, (uint)held, (uint)code)) {
      UnregisterHotKey(IntPtr.Zero, 1);
      throw new Exception("No app holds this global shortcut");
    }
    if (Marshal.GetLastWin32Error() != 1409) throw new Exception("Windows did not say who holds the shortcut: " + Marshal.GetLastWin32Error());
    for (var id = 1; id <= 200; id++) ToHosts(0x312, new IntPtr(id), Pair(held, code));
    return true;
  }

  static object Choose(IntPtr window, IntPtr menu, string[] path) {
    if (path.Length == 0) {
      var listed = Listed(menu);
      Dismiss(window);
      return listed;
    }
    foreach (var title in path) {
      var rows = Enumerable.Range(0, GetMenuItemCount(menu)).Where(each => Title(menu, each) != "").Select(each => new { place = each, title = Title(menu, each) }).ToList();
      var at = rows.FindIndex(row => row.title == title);
      if (at < 0 || (GetMenuState(menu, (uint)rows[at].place, 0x400) & 3) != 0) {
        Dismiss(window);
        throw new Exception(at < 0 ? "No menu item " + title : "The menu item " + title + " is disabled");
      }
      for (var step = title == path[0] ? -1 : 0; step < at; step++) Tap(window, 0x28);
      var inner = GetSubMenu(menu, rows[at].place);
      Tap(window, inner == IntPtr.Zero ? 0x0D : 0x27);
      menu = inner;
    }
    return null;
  }

  static void Dismiss(IntPtr window) {
    Awaited(() => {
      if (!Menus().Any()) return "closed";
      Tap(window, 0x1B);
      return null;
    }, "The app menu did not close");
  }

  static void Tap(IntPtr window, int code) {
    PostMessage(window, 0x100, new IntPtr(code), new IntPtr(1 | (int)MapVirtualKey((uint)code, 0) << 16));
    Thread.Sleep(80);
  }

  static string Title(IntPtr menu, int at) {
    var text = new StringBuilder(400);
    GetMenuString(menu, (uint)at, text, text.Capacity, 0x400);
    return text.ToString().Split('\t')[0].Replace("&", "");
  }

  static object[] Listed(IntPtr menu) {
    return Enumerable.Range(0, GetMenuItemCount(menu)).Where(at => Title(menu, at) != "").Select(at => {
      var inner = GetSubMenu(menu, at);
      return (object)new { title = Title(menu, at), enabled = (GetMenuState(menu, (uint)at, 0x400) & 3) == 0, items = inner == IntPtr.Zero ? null : Listed(inner) };
    }).ToArray();
  }

  static object Picture(IntPtr window) {
    var frame = Frame(window);
    using (var picture = new Bitmap(frame[2], frame[3]))
    using (var bytes = new MemoryStream()) {
      using (var graphics = Graphics.FromImage(picture)) {
        var canvas = graphics.GetHdc();
        var drawn = PrintWindow(window, canvas, 2);
        graphics.ReleaseHdc(canvas);
        if (!drawn) throw new Exception("The window could not be pictured");
      }
      picture.Save(bytes, ImageFormat.Jpeg);
      return new { base64 = Convert.ToBase64String(bytes.ToArray()) };
    }
  }

  static object Board(string[] words) {
    switch (words[0]) {
      case "save":
        kept = new DataObject();
        var now = Clipboard.GetDataObject();
        foreach (var format in now == null ? new string[0] : now.GetFormats(false)) {
          try { kept.SetData(format, now.GetData(format, false)); } catch (Exception) { }
        }
        return "{}";
      case "files":
        var files = new StringCollection();
        files.AddRange(words.Skip(1).ToArray());
        Clipboard.SetFileDropList(files);
        return "";
      case "count": return Clipboard.GetFileDropList().Count.ToString();
      case "restore": Restore(); return "";
      default: throw new Exception("Unknown clipboard word: " + words[0]);
    }
  }

  static void Restore() {
    if (kept == null) return;
    if (kept.GetFormats().Length == 0) Clipboard.Clear(); else Clipboard.SetDataObject(kept, true);
    kept = null;
  }
}
