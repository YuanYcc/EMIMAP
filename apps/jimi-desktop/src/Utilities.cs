using static JimiMaster.NativeStyles;

namespace JimiMaster;

internal sealed partial class MainForm
{
    private readonly List<AppButton> adapterActions = new();
    private readonly ChoiceButton<string> packages = new("请选择软件", id => id);
    private static bool CompactTools(float h) => h < 535;

    private static SurfacePanel UtilityHeader(string title, string hint)
    {
        return new SurfacePanel
        {
            AccessibleName = title,
            Scene = (g, w, h) =>
            {
                bool shortPage = CompactTools(h);
                g.TextLine(title, 29, shortPage ? 7 : 15, w - 403, 39, shortPage ? 22 : 25, Ink, true);
                g.TextLine(hint, 30, shortPage ? 41 : 55, w - 382, 23, 13, Secondary);
            }
        };
    }

    private void UpdateUtilities()
    {
        adapters.Enabled = !busy && adapters.Items.Count > 0;
        bool selected = !busy && adapters.SelectedItem is Adapter;
        foreach (var action in adapterActions) action.Enabled = selected;
        dns.Enabled = selected;
        packages.Enabled = question.Enabled = !busy;
    }

    private void BuildUtilities()
    {
        var network = UtilityHeader("网络与 DNS", "只在本机显示网卡与 IP 地址。修改前请确认可恢复连接。");
        var networkOutput = NewOutput(network, "选择「读取网卡」查看当前连接。\n\n调整静态 DNS 前，会先保存原配置。若正在远程操作，请避免禁用当前网卡。");
        var read = ActionButton(network, "读取网卡", Symbol.Refresh, Tone.Solid, 129, () => Execute("读取网卡", networkOutput.Text, async () =>
        {
            adapters.SetChoices([]);
            var result = await SystemTasks.ReadNetwork();
            adapters.SetChoices(result.Adapters);
            return result.Description;
        }));
        var addresses = ActionButton(network, "IP 配置", Symbol.Net, Tone.Edge, 111, () => Execute("读取 IP 配置", networkOutput.Text, async () => await SystemTasks.IpConfig()));
        var controls = NewActionCard("网络适配器", Symbol.Net, "IPv4 DNS", "远程操作请谨慎禁用网卡。", "应用前先保存恢复快照。");
        controls.Controls.Add(adapters);
        var address = Inputs.Wrap(controls, dns, "IPv4 DNS 地址");
        var enable = ActionButton(controls, "启用网卡", Symbol.None, Tone.Edge, 124, () => Execute("启用网卡", networkOutput.Text, () => ChangeAdapter(true)));
        var disable = ActionButton(controls, "禁用网卡", Symbol.None, Tone.Stop, 124, () => Execute("禁用网卡", networkOutput.Text, () => ChangeAdapter(false)));
        var apply = ActionButton(controls, "应用 DNS", Symbol.None, Tone.Soft, 108, () => Execute("配置 DNS", networkOutput.Text, ApplyDns));
        var restore = ActionButton(controls, "恢复 DNS 快照", Symbol.None, Tone.Edge, 132, () => Execute("恢复 DNS 快照", networkOutput.Text, RestoreDns));
        adapterActions.AddRange([apply, restore, enable, disable]);
        adapters.SelectionChanged += (_, _) => UpdateUtilities();
        ArrangeActions(controls, adapters, enable, disable, address, apply, restore);
        BuildUtility(network, controls, networkOutput.Card, read, addresses);

        var developer = UtilityHeader("开发助手", "检测工具路径，从受控清单选择软件，或查看本地操作建议。");
        var devOutput = NewOutput(developer, "先检查开发工具，查看 Git、Node.js、Python 等程序的位置。\n\n本地方案仅根据关键词匹配，不向外部服务发送内容。");
        var check = ActionButton(developer, "检查开发工具", Symbol.Refresh, Tone.Solid, 151, () => Execute("检查开发工具", devOutput.Text, async () => await Task.Run(() => LocalTools.Inspect(Environment.GetEnvironmentVariable("PATH")))));
        var commands = new AppButton("查看命令", Symbol.Terminal, Tone.Edge, 118, () =>
            devOutput.Text.Text = "只读诊断\n\nCMD  ·  ipconfig /all\nPowerShell  ·  Get-NetIPConfiguration\n\n可在「网络与 DNS」页点击对应按钮运行。");
        developer.Controls.Add(commands);
        actions.Add(commands);
        var tools = NewActionCard("安装开发工具", Symbol.Terminal, "本地方案", "通过 Windows 软件包管理器安装。", "支持网络、DNS、开发环境与硬件。");
        packages.SetChoices(["Git.Git", "OpenJS.NodeJS.LTS", "Python.Python.3.12"], true);
        tools.Controls.Add(packages);
        var request = Inputs.Wrap(tools, question, "输入要解决的问题");
        var install = ActionButton(tools, "安装选中工具", Symbol.Download, Tone.Edge, 160, () => Execute("安装开发工具", devOutput.Text, async () =>
        {
            string package = (string)packages.SelectedItem!;
            if (!Confirm("安装开发工具", $"winget install --source winget --id {package} --exact\n\n将启动官方 winget 安装流程。安装程序可能单独请求权限。可在 Windows 的“已安装的应用”卸载。")) return null;
            return await SystemTasks.InstallTool(package);
        }));
        var plan = new AppButton("生成本地方案", Symbol.Note, Tone.Soft, 165, () => ExplainPlan(devOutput.Text));
        tools.Controls.Add(plan);
        actions.Add(plan);
        question.KeyDown += (_, ev) =>
        {
            if (ev.KeyCode != Keys.Enter) return;
            plan.PerformClick();
            ev.SuppressKeyPress = true;
        };
        ArrangeActions(tools, packages, install, null, request, plan, null);
        BuildUtility(developer, tools, devOutput.Card, check, commands);
        UpdateUtilities();
    }

    private static SurfacePanel NewActionCard(string title, Symbol glyph, string second, string hint, string detail)
    {
        return new SurfacePanel
        {
            Card = true,
            AccessibleName = title,
            Scene = (g, w, h) =>
            {
                float mid = h / 2;
                bool shortCard = h < 427;
                g.Glyph(glyph, 22, shortCard ? 15 : 23, 20, Blue);
                g.TextLine(title, 52, shortCard ? 7 : 15, w - 75, 36, 16, Ink, true);
                g.Rule(22, mid - 1, w - 22, mid - 1);
                g.Glyph(Symbol.Cards, 22, mid + (shortCard ? 15 : 23), 20, Blue);
                g.TextLine(second, 52, mid + (shortCard ? 7 : 15), w - 75, 36, 16, Ink, true);
                if (h >= 389)
                {
                    g.TextLine(hint, 23, mid - 43, w - 46, 26, 12.5f, Secondary);
                    g.TextLine(detail, 23, h - 43, w - 46, 26, 12.5f, Secondary);
                }
            }
        };
    }

    private static void ArrangeActions(SurfacePanel panel, Control firstInput, Control a, Control? b, Control secondInput, Control c, Control? d)
    {
        panel.Arrange = (w, h) =>
        {
            float space = w - 44;
            float group = (space - 10) / 2;
            float offset = h < 427 ? 48 : 65;
            float step = h < 389 ? 48 : 56;
            float size = h < 389 ? 38 : 43;
            void Group(float y, Control input, Control left, Control? right)
            {
                input.Place(22, y, space, size);
                left.Place(22, y + step, right == null ? space : group, size);
                right?.Place(32 + group, y + step, group, size);
            }
            Group(offset, firstInput, a, b);
            Group(offset + h / 2, secondInput, c, d);
        };
    }

    private (SurfacePanel Card, Readout Text) NewOutput(Control parent, string initial)
    {
        var card = new SurfacePanel { Card = true, Scene = (g, w, h) => g.Header("操作结果", Symbol.Note) };
        var text = new Readout(parent.AccessibleName + "的操作结果") { Text = initial };
        var copy = new AppButton("复制", Symbol.Copy, Tone.Ghost, 85, () => CopyOutput(text.Text));
        card.Controls.AddRange([text, copy]);
        card.Arrange = (w, h) =>
        {
            text.Place(25, 68, w - 50, h - 93);
            copy.Place(w - 99, 13, 81, 36);
        };
        return (card, text);
    }

    private void BuildUtility(SurfacePanel page, Control settings, Control output, AppButton primary, AppButton secondary)
    {
        page.Controls.AddRange([settings, output]);
        page.Arrange = (w, h) =>
        {
            float width = Math.Clamp(w * .36f, 322, 462);
            float top = CompactTools(h) ? 74 : 95;
            float y = CompactTools(h) ? 14 : 25;
            primary.Place(w - 40 - primary.DesiredWidth - secondary.DesiredWidth, y, primary.DesiredWidth, 42);
            secondary.Place(w - 28 - secondary.DesiredWidth, y, secondary.DesiredWidth, 42);
            settings.Place(28, top, width, h - top);
            output.Place(46 + width, top, w - width - 74, h - top);
        };
        Register(page);
    }
}
