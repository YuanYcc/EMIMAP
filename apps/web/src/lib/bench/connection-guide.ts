export const platforms = {
  android: "Android",
  apple: "iPhone / iPad",
} as const;
export const goals = {
  files: "传输文件",
  screen: "投屏",
  connect: "连接设备",
} as const;
export const issues = {
  start: "从头开始",
  missing: "电脑找不到设备",
  trust: "没有授权提示",
  unstable: "连接频繁中断",
} as const;
export type Platform = keyof typeof platforms;
export type Goal = keyof typeof goals;
export type Issue = keyof typeof issues;
type Check = [string, string];

const cable: Check = [
  "确认数据线和接口",
  "解锁设备，使用支持数据传输的线直连电脑。部分充电线不提供数据通道，优先换线、换接口排除接触问题。",
];
const tips: Record<Exclude<Issue, "start">, Check> = {
  missing: [
    "确认电脑能看到设备",
    "打开 Windows 设备管理器，观察插入前后是否出现新设备。若出现警示图标，请先查看错误信息，仅从 Windows 更新或设备厂商获取驱动。",
  ],
  trust: [
    "检查锁屏和组织限制",
    "确保电脑和设备都处于解锁状态，重新连接并查看通知。如果设备由单位管理，先向管理员确认 USB 权限。",
  ],
  unstable: [
    "隔离连接问题",
    "停止正在传输的任务并安全断开。移除扩展坞、集线器和延长线，换用直连接口，再用一份小文件验证。",
  ],
};

export function guide(platform: Platform, goal: Goal, issue: Issue) {
  const apple = platform === "apple";
  const cast = goal === "screen";
  const wireless = apple && cast;
  const rows: Check[] = [];
  if (wireless) {
    rows.push([
      "核对接收端",
      "iPhone 和 iPad 的屏幕镜像需要支持隔空播放的接收端。Windows 的「Apple 设备」可管理和同步设备，本身不提供隔空播放接收。",
    ]);
    rows.push([
      "检查无线网络",
      "确保发送端和接收端使用同一可信网络。访客网络的客户端隔离可能影响发现。",
    ]);
    if (issue === "unstable")
      rows.push([
        "确认网络稳定",
        "暂停大流量任务，靠近路由器后再试。检查接收端是否休眠或切换了网络。",
      ]);
    if (issue === "trust")
      rows.push([
        "核对授权方式",
        "查看接收端显示的隔空播放代码，设备锁屏或接收端禁止投放时可能不会出现确认界面。",
      ]);
    if (issue === "missing")
      rows.push([
        "检查可见范围",
        "确认接收端已开启隔空播放，允许当前网络内的设备连接。需要管理员授权时请先取得许可。",
      ]);
    rows.push([
      "发起镜像",
      "在控制中心选择「屏幕镜像」，核对接收设备名称后连接。结束时回到该菜单停止镜像。",
    ]);
  } else {
    rows.push(cable);
    if (issue !== "start") rows.push(tips[issue]);
    if (apple) {
      rows.push([
        "使用 Apple 设备",
        "在 Windows 打开官方「Apple 设备」应用。选择要管理的设备，在自己的设备上核对并确认「信任此电脑」。",
      ]);
      if (goal === "files")
        rows.push([
          "选择支持共享的应用",
          "进入「文件」，仅在支持文件共享的应用与电脑之间复制。照片可在 Windows「照片」中导入。",
        ]);
      rows.push([
        "确认同步完成",
        "等候进度结束，核对文件可正常打开。点按弹出按钮后再断开数据线。",
      ]);
    } else if (cast) {
      rows.push([
        "核对工具来源",
        "在自己的电脑上使用官方 Android 平台工具和 scrcpy 项目提供的发行包。只在个人可信设备上使用调试功能。",
      ]);
      rows.push([
        "核对 USB 调试授权",
        "按手机厂商的说明打开开发者选项和 USB 调试，仅在核对电脑身份后允许调试。未授权时应先停止连接。",
      ]);
      rows.push([
        "在电脑端打开 scrcpy",
        "确认只连接了目标设备。屏幕内容可能包含通知，请先关闭敏感提示。结束后关闭调试并撤销不再需要的授权。",
      ]);
    } else {
      rows.push([
        "选择文件传输模式",
        "在手机通知栏打开 USB 用途，选择「文件传输 / Android Auto」。仅充电模式下电脑无法读取文件。普通文件传输无需 USB 调试。",
      ]);
      if (goal === "files")
        rows.push([
          "复制一份小文件",
          "从电脑的「此电脑」打开便携设备，先复制一份小文件并核对内容。确认完整后再批量传输。",
        ]);
      rows.push([
        "检查结果并退出",
        "核对设备是否在文件管理器中稳定显示，等待复制结束，按系统提示安全断开。",
      ]);
    }
  }
  const refs = apple
    ? wireless
      ? [["隔空播放和镜像", "https://support.apple.com/zh-cn/102661"]]
      : [
          [
            "Apple 设备使用手册",
            "https://support.apple.com/zh-cn/guide/devices-windows/welcome/windows",
          ],
        ]
    : cast
      ? [
          [
            "Android 平台工具",
            "https://developer.android.com/tools/adb?hl=zh-cn",
          ],
          ["scrcpy 项目", "https://github.com/Genymobile/scrcpy"],
        ]
      : [
          [
            "Android 文件传输",
            "https://support.google.com/android/answer/9064445?hl=zh-Hans",
          ],
        ];
  return { rows, refs: refs as Check[], wireless };
}
