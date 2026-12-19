using static JimiMaster.NativeStyles;

namespace JimiMaster;

// System message boxes can pick a font without CJK glyphs even when the
// application has a suitable one. Keep every notice selectable and scrollable.
internal static class ActionDialog
{
    internal static bool Confirm(Form owner, string title, string message, string approve = "确认继续") =>
        Show(owner, title, message, approve);

    internal static void Inform(Form owner, string title, string message) => Show(owner, title, message, null);

    private static bool Show(Form owner, string title, string message, string? approve)
    {
        bool question = approve != null;
        int lines = message.ReplaceLineEndings("\n").Split('\n').Sum(line => Math.Max(1, (line.Length + 28) / 29));
        using var window = new Form();
        window.SuspendLayout();
        window.AutoScaleDimensions = new SizeF(96, 96);
        window.AutoScaleMode = AutoScaleMode.Dpi;
        window.Text = title;
        window.AccessibleName = title;
        window.AccessibleRole = AccessibleRole.Dialog;
        window.Icon = owner.Icon;
        window.Font = UiFont(10);
        window.StartPosition = FormStartPosition.CenterParent;
        window.ShowInTaskbar = false;
        window.MinimizeBox = false;
        window.MaximizeBox = false;
        window.BackColor = Paper;
        window.ClientSize = new Size(528, Math.Clamp(176 + lines * 24, 246, 526));
        window.MinimumSize = new Size(375, 246);

        var panel = new SurfacePanel
        {
            Dock = DockStyle.Fill,
            Scene = (g, w, _) =>
            {
                g.Glyph(question ? Symbol.Shield : Symbol.Note, 22, 21, 21, question ? Blue : Secondary);
                g.TextLine(title, 54, 12, w - 75, 40, 19, Ink, true);
            }
        };
        var body = new SurfacePanel { Card = true, TabIndex = 2 };
        var content = new Readout(title + "说明") { Text = message, TabStop = true };
        body.Controls.Add(content);
        body.Arrange = (w, h) => content.Place(16, 14, w - 32, h - 29);

        // Enter without explicitly focusing the primary action, Escape and the
        // window close control must all leave consequential actions unapproved.
        var cancel = new AppButton(question ? "取消" : "关闭", Symbol.None, Tone.Edge, 96)
            { DialogResult = DialogResult.Cancel, TabIndex = 0 };
        var accept = new AppButton(approve ?? "", Symbol.Check, Tone.Solid, 140)
            { DialogResult = DialogResult.OK, Visible = question, TabIndex = 1 };
        panel.Controls.AddRange([body, cancel, accept]);
        panel.Arrange = (w, h) =>
        {
            body.Place(19, 61, w - 38, h - 130);
            cancel.Place(w - (question ? 265 : 115), h - 58, 96, 40);
            accept.Place(w - 159, h - 58, 140, 40);
        };
        window.Controls.Add(panel);
        window.CancelButton = cancel;
        window.AcceptButton = cancel;
        window.ResumeLayout(true);
        window.Shown += (_, _) => { FitScreen(window); cancel.Focus(); };
        return window.ShowDialog(owner) == DialogResult.OK && question;
    }
}
