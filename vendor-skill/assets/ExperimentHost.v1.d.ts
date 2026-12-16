/** 小学科学/生物独立 H5 页面与学习机宿主的 API v1。当前 APK 尚未实装时按无宿主 5s 独立运行。 */
export type BridgeErrorCode =
  | 'INVALID_ARGUMENT'
  | 'MESSAGE_TOO_LARGE'
  | 'CONTEXT_UNAVAILABLE'
  | 'QUEUE_UNAVAILABLE'
  | 'TIMEOUT'
  | 'DOCUMENT_CLOSED'
  | 'INVALID_STATE'
  | 'TRANSPORT_ERROR';

export type BridgeResult<T> =
  | { readonly ok: true; readonly data: T }
  | { readonly ok: false; readonly error: { readonly code: BridgeErrorCode } };

/** 已接收当前调用；不表示日志落库、页面已关闭或业务已完成。 */
export interface Accepted { readonly accepted: true }

export interface ContextOptions {
  /** 仅选择教材查询学科，不改变 experiment.subjectCode。省略/null 使用已知实验学科。 */
  readonly textbookSubjectCode?: string | null;
}

export interface ExperimentContext {
  readonly user: {
    readonly userId: string | null;
    readonly phaseCode: string | null;
    readonly gradeCode: string | null;
    readonly areaCode: string | null;
  };
  readonly experiment: {
    readonly id: string | null;
    readonly name: string | null;
    readonly subjectCode: string | null;
  };
  readonly entry: {
    readonly tabType: string | null;
    readonly chapterType: string | null;
    readonly chapterTab: string | null;
  };
  readonly textbook: {
    readonly subjectCode: string | null;
    readonly bookCode: string | null;
    readonly bookName: string | null;
    readonly versionCode: string | null;
    readonly gradeCode: string | null;
    readonly phaseCode: string | null;
    readonly source: 'entry' | 'current';
  } | null;
}

export type PageErrorCode =
  | 'init_failed'
  | 'critical_asset_failed'
  | 'runtime_fatal'
  | 'unsupported_environment';

/** 仅下列六项 API；音频由 H5 标准媒体能力/WebView 管理，媒体行为另行验收，不增加音频桥方法。 */
export interface ExperimentHostApi {
  readonly apiVersion: 1;
  /** 每次重新读取信息。所有通信 API 都 resolve BridgeResult，不因通信失败 reject。 */
  getContext(options?: ContextOptions): Promise<BridgeResult<ExperimentContext>>;
  /** 完整字段；调用时同步序列化，Promise 表示宿主入队受理结果，不是日志服务回执。 */
  trackEvent(opCode: string, fields: Readonly<Record<string, string>>): Promise<BridgeResult<Accepted>>;
  notifyReady(): Promise<BridgeResult<Accepted>>;
  notifyError(code: PageErrorCode): Promise<BridgeResult<Accepted>>;
  /** 只交出退出意图。ACK 不代表已退出，调用方不得提前清空课程现场。 */
  requestClose(): Promise<BridgeResult<Accepted>>;
  /** 仅真正结束资源会话前触发一次；回调须同步交出日志，返回的 Promise 不会被等待。 */
  onBeforeClose(callback: () => void): () => void;
}

declare global {
  interface Window {
    /** 由新宿主提供，资产不实现/替换该对象；对象出现时已具备全部 v1 方法。 */
    readonly ExperimentHost?: ExperimentHostApi;
  }
  interface WindowEventMap {
    /** 对象可用后派发一次；先注册监听，再同步检查对象，兼顾早到/晚到。 */
    experimentHostReady: CustomEvent<{ readonly apiVersion: 1 }>;
  }
}
