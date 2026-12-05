export type StockSetting = { id:string; secid:string; symbol:string; name:string; english:string; category:string; label:string; currency:string; market:string; mark:string; color:string; source:string };
export type WorkbenchSettings = {
 documentUrl:string; documentId:string; sheetTitle:string; viewId:string; openStates:string[]; todoState:string;
 fields:Record<'title'|'owner'|'status'|'created'|'due'|'project'|'proposer',string>;
 reminderGroupName:string; reminderChatId:string; weatherCity:string; weatherLatitude:number; weatherLongitude:number; stocks:StockSetting[];
};
export const defaultValues: Record<string,unknown>;
export const defaultSettings: WorkbenchSettings;
export function parseSettings(values?:Record<string,unknown>):WorkbenchSettings;
