/* The system's one icon family: Phosphor (MIT, free, no credit line needed).
   Page and menu icons are two-tone: navy line + a lilac fill (var(--icon-fill), see index.css).
   Small controls (arrows, close, check, plus) are a plain line. Names match the old lucide ones
   so every screen switched by changing only its import. */
import type { ComponentType, CSSProperties } from 'react';
import {
  Archive as PhArchive,
  ArrowCounterClockwise as PhArrowCounterClockwise,
  ArrowDownLeft as PhArrowDownLeft,
  ArrowLeft as PhArrowLeft,
  ArrowRight as PhArrowRight,
  ArrowUpRight as PhArrowUpRight,
  ArrowsClockwise as PhArrowsClockwise,
  ArrowsSplit as PhArrowsSplit,
  Bed as PhBed,
  Bell as PhBell,
  BellSlash as PhBellSlash,
  BookOpen as PhBookOpen,
  Broom as PhBroom,
  Buildings as PhBuildings,
  Camera as PhCamera,
  Desktop as PhDesktop,
  CalendarBlank as PhCalendarBlank,
  CalendarCheck as PhCalendarCheck,
  CalendarDots as PhCalendarDots,
  CalendarPlus as PhCalendarPlus,
  CalendarSlash as PhCalendarSlash,
  CalendarX as PhCalendarX,
  CallBell as PhCallBell,
  CaretDown as PhCaretDown,
  CaretLeft as PhCaretLeft,
  CaretRight as PhCaretRight,
  CaretUp as PhCaretUp,
  ChartBar as PhChartBar,
  ChatCircleText as PhChatCircleText,
  Check as PhCheck,
  CheckCircle as PhCheckCircle,
  Checks as PhChecks,
  Circle as PhCircle,
  CircleNotch as PhCircleNotch,
  ClipboardText as PhClipboardText,
  Clock as PhClock,
  ClockCountdown as PhClockCountdown,
  ClockCounterClockwise as PhClockCounterClockwise,
  Compass as PhCompass,
  Copy as PhCopy,
  CreditCard as PhCreditCard,
  Crown as PhCrown,
  CurrencyCircleDollar as PhCurrencyCircleDollar,
  CursorClick as PhCursorClick,
  DeviceMobile as PhDeviceMobile,
  DoorOpen as PhDoorOpen,
  DownloadSimple as PhDownloadSimple,
  Envelope as PhEnvelope,
  Eye as PhEye,
  EyeSlash as PhEyeSlash,
  FileCsv as PhFileCsv,
  FileText as PhFileText,
  Flask as PhFlask,
  FloppyDisk as PhFloppyDisk,
  FunnelX as PhFunnelX,
  GearSix as PhGearSix,
  Globe as PhGlobe,
  GraduationCap as PhGraduationCap,
  Hammer as PhHammer,
  House as PhHouse,
  Info as PhInfo,
  Key as PhKey,
  KeyReturn as PhKeyReturn,
  Lightbulb as PhLightbulb,
  LinkSimple as PhLinkSimple,
  List as PhList,
  Lock as PhLock,
  LockOpen as PhLockOpen,
  MagicWand as PhMagicWand,
  MagnifyingGlass as PhMagnifyingGlass,
  MapPin as PhMapPin,
  Minus as PhMinus,
  Money as PhMoney,
  Moon as PhMoon,
  Package as PhPackage,
  PaperPlaneTilt as PhPaperPlaneTilt,
  PencilSimple as PhPencilSimple,
  Phone as PhPhone,
  Play as PhPlay,
  Plug as PhPlug,
  PlugsConnected as PhPlugsConnected,
  Plus as PhPlus,
  Power as PhPower,
  Printer as PhPrinter,
  Prohibit as PhProhibit,
  Pulse as PhPulse,
  Receipt as PhReceipt,
  SealPercent as PhSealPercent,
  ShieldCheck as PhShieldCheck,
  ShieldSlash as PhShieldSlash,
  ShieldWarning as PhShieldWarning,
  SignIn as PhSignIn,
  SignOut as PhSignOut,
  SlidersHorizontal as PhSlidersHorizontal,
  Sparkle as PhSparkle,
  SquaresFour as PhSquaresFour,
  Stack as PhStack,
  Star as PhStar,
  Tag as PhTag,
  Ticket as PhTicket,
  Timer as PhTimer,
  Trash as PhTrash,
  Tray as PhTray,
  TreeStructure as PhTreeStructure,
  TrendUp as PhTrendUp,
  UploadSimple as PhUploadSimple,
  User as PhUser,
  UserCheck as PhUserCheck,
  UserGear as PhUserGear,
  UserMinus as PhUserMinus,
  Users as PhUsers,
  Wallet as PhWallet,
  Warning as PhWarning,
  WarningCircle as PhWarningCircle,
  WebhooksLogo as PhWebhooksLogo,
  Wrench as PhWrench,
  X as PhX,
  type Icon as PhosphorIcon,
} from '@phosphor-icons/react';

export type IconProps = {
  size?: number | string;
  strokeWidth?: number;
  className?: string;
  color?: string;
  style?: CSSProperties;
  'aria-hidden'?: boolean | 'true' | 'false';
  'aria-label'?: string;
};
export type LucideIcon = ComponentType<IconProps>;

function icon(P: PhosphorIcon, tone: 'duo' | 'line'): LucideIcon {
  const C = ({ size = 20, strokeWidth, className, ...rest }: IconProps) => (
    <P
      size={typeof size === 'number' ? Math.round(size * 1.15) : size}
      weight={tone === 'duo' ? 'duotone' : strokeWidth !== undefined && strokeWidth >= 2.2 ? 'bold' : 'regular'}
      className={[tone === 'duo' ? 'ph-duo' : 'ph-line', 'shrink-0', className].filter(Boolean).join(' ')}
      {...rest}
    />
  );
  C.displayName = P.displayName;
  return C;
}

export const Activity = icon(PhPulse, 'line');
export const AlertTriangle = icon(PhWarning, 'duo');
export const Archive = icon(PhArchive, 'duo');
export const ArrowDownLeft = icon(PhArrowDownLeft, 'line');
export const ArrowLeft = icon(PhArrowLeft, 'line');
export const ArrowRight = icon(PhArrowRight, 'line');
export const ArrowUpRight = icon(PhArrowUpRight, 'line');
export const Ban = icon(PhProhibit, 'duo');
export const Banknote = icon(PhMoney, 'duo');
export const BarChart3 = icon(PhChartBar, 'duo');
export const BedDouble = icon(PhBed, 'duo');
export const Bell = icon(PhBell, 'duo');
export const BellOff = icon(PhBellSlash, 'duo');
export const BookOpen = icon(PhBookOpen, 'duo');
export const Boxes = icon(PhPackage, 'duo');
export const BrushCleaning = icon(PhBroom, 'duo');
export const Building2 = icon(PhBuildings, 'duo');
export const Cable = icon(PhPlugsConnected, 'duo');
export const CalendarCheck = icon(PhCalendarCheck, 'duo');
export const CalendarCheck2 = icon(PhCalendarCheck, 'duo');
export const CalendarCog = icon(PhCalendarDots, 'duo');
export const CalendarDays = icon(PhCalendarDots, 'duo');
export const CalendarOff = icon(PhCalendarSlash, 'duo');
export const CalendarPlus = icon(PhCalendarPlus, 'duo');
export const CalendarRange = icon(PhCalendarBlank, 'duo');
export const CalendarX2 = icon(PhCalendarX, 'duo');
export const Camera = icon(PhCamera, 'duo');
export const Check = icon(PhCheck, 'line');
export const CheckCheck = icon(PhChecks, 'line');
export const CheckCircle2 = icon(PhCheckCircle, 'duo');
export const ChevronDown = icon(PhCaretDown, 'line');
export const ChevronLeft = icon(PhCaretLeft, 'line');
export const ChevronRight = icon(PhCaretRight, 'line');
export const ChevronUp = icon(PhCaretUp, 'line');
export const Circle = icon(PhCircle, 'line');
export const CircleAlert = icon(PhWarningCircle, 'duo');
export const CircleCheck = icon(PhCheckCircle, 'duo');
export const CircleDollarSign = icon(PhCurrencyCircleDollar, 'duo');
export const ClipboardList = icon(PhClipboardText, 'duo');
export const Clock = icon(PhClock, 'duo');
export const Compass = icon(PhCompass, 'duo');
export const ConciergeBell = icon(PhCallBell, 'duo');
export const Copy = icon(PhCopy, 'line');
export const CornerDownLeft = icon(PhKeyReturn, 'line');
export const CreditCard = icon(PhCreditCard, 'duo');
export const Crown = icon(PhCrown, 'duo');
export const DoorOpen = icon(PhDoorOpen, 'duo');
export const Monitor = icon(PhDesktop, 'duo');
export const Download = icon(PhDownloadSimple, 'line');
export const Eye = icon(PhEye, 'line');
export const EyeOff = icon(PhEyeSlash, 'line');
export const FileClock = icon(PhClockCountdown, 'duo');
export const FileSpreadsheet = icon(PhFileCsv, 'duo');
export const FileText = icon(PhFileText, 'duo');
export const FilterX = icon(PhFunnelX, 'line');
export const FlaskConical = icon(PhFlask, 'duo');
export const Globe = icon(PhGlobe, 'duo');
export const GraduationCap = icon(PhGraduationCap, 'duo');
export const Hammer = icon(PhHammer, 'duo');
export const History = icon(PhClockCounterClockwise, 'duo');
export const Home = icon(PhHouse, 'duo');
export const Inbox = icon(PhTray, 'duo');
export const Info = icon(PhInfo, 'duo');
export const KeyRound = icon(PhKey, 'duo');
export const Layers = icon(PhStack, 'duo');
export const LayoutDashboard = icon(PhSquaresFour, 'duo');
export const Lightbulb = icon(PhLightbulb, 'duo');
export const Link2 = icon(PhLinkSimple, 'line');
export const Loader2 = icon(PhCircleNotch, 'line');
export const Lock = icon(PhLock, 'duo');
export const LogIn = icon(PhSignIn, 'line');
export const LogOut = icon(PhSignOut, 'line');
export const Mail = icon(PhEnvelope, 'duo');
export const MapPin = icon(PhMapPin, 'duo');
export const Menu = icon(PhList, 'line');
export const MessageSquare = icon(PhChatCircleText, 'duo');
export const Minus = icon(PhMinus, 'line');
export const Moon = icon(PhMoon, 'duo');
export const MousePointerClick = icon(PhCursorClick, 'duo');
export const Pencil = icon(PhPencilSimple, 'line');
export const Phone = icon(PhPhone, 'duo');
export const Play = icon(PhPlay, 'duo');
export const Plug = icon(PhPlug, 'duo');
export const Plus = icon(PhPlus, 'line');
export const Power = icon(PhPower, 'line');
export const PowerOff = icon(PhPower, 'line');
export const Printer = icon(PhPrinter, 'duo');
export const Receipt = icon(PhReceipt, 'duo');
export const ReceiptText = icon(PhReceipt, 'duo');
export const RefreshCw = icon(PhArrowsClockwise, 'line');
export const RotateCcw = icon(PhArrowCounterClockwise, 'line');
export const Save = icon(PhFloppyDisk, 'duo');
export const Search = icon(PhMagnifyingGlass, 'line');
export const Send = icon(PhPaperPlaneTilt, 'duo');
export const Settings = icon(PhGearSix, 'duo');
export const Settings2 = icon(PhSlidersHorizontal, 'duo');
export const ShieldAlert = icon(PhShieldWarning, 'duo');
export const ShieldCheck = icon(PhShieldCheck, 'duo');
export const ShieldOff = icon(PhShieldSlash, 'duo');
export const Smartphone = icon(PhDeviceMobile, 'duo');
export const Sparkles = icon(PhSparkle, 'duo');
export const Split = icon(PhArrowsSplit, 'line');
export const Star = icon(PhStar, 'duo');
export const Tag = icon(PhTag, 'duo');
export const Ticket = icon(PhTicket, 'duo');
export const TicketPercent = icon(PhSealPercent, 'duo');
export const TimerOff = icon(PhTimer, 'duo');
export const Trash2 = icon(PhTrash, 'duo');
export const TrendingUp = icon(PhTrendUp, 'line');
export const TriangleAlert = icon(PhWarning, 'duo');
export const Unlock = icon(PhLockOpen, 'duo');
export const Upload = icon(PhUploadSimple, 'line');
export const User = icon(PhUser, 'duo');
export const UserCheck = icon(PhUserCheck, 'duo');
export const UserCog = icon(PhUserGear, 'duo');
export const UserX = icon(PhUserMinus, 'duo');
export const Users = icon(PhUsers, 'duo');
export const Wallet = icon(PhWallet, 'duo');
export const Wand2 = icon(PhMagicWand, 'duo');
export const Webhook = icon(PhWebhooksLogo, 'duo');
export const Workflow = icon(PhTreeStructure, 'duo');
export const Wrench = icon(PhWrench, 'duo');
export const X = icon(PhX, 'line');
