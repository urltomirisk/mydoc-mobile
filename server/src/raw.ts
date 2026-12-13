// Формы ответов MyDoc API (по документации https://api.my-doc.kz/). Только используемые поля.
export interface RawBranch { id: number; name: string; short_name: string }
export interface RawPatient {
  id: number; branch_id: number; fio: string; dob: string; sex: number; phone: string; iin: string; online_access: number;
}
export interface RawUser { id: number; fullname: string; username: string }
export interface RawService { id: number; branch_id: number; cat_id: number; name: string; cost: string | number; duration: number; status: number }
export interface RawJournalDetail { detail_id: number; service_id: number; cost: number; duration: number; detail_status: number }
export interface RawJournal {
  id: number; patient_id: number; day: number; timefrom: number; timeto: number; master_id: number;
  status: number; rec_status: number; branch_id: number; details: RawJournalDetail[];
}
export interface RawSeeing {
  id: number; patient_id: number; user_id: number; create_date: number; branch_id: number;
  details: { detail_id: number; group_num: number; group_name: string; data: string }[];
}
export interface RawBookingServices {
  categories: { id: number; name: string; branch_id: number }[];
  services: { id: number; cat_id: number; name: string; cost: number; duration: number; status: number }[];
}
export interface RawBookingStaff { id: number; fullname: string; position: string; rating: number | null }
export interface RawAvailability {
  date: string | null; slots: { from_time: string; to_time: string }[]; available_dates: string[];
}
export interface RawWorktime { branch_id: number; user_id: number; doc_id: number }
export interface RawCountry { id: number; code: string }
export interface RawCreated { id: number; day: string; time_from: string; time_to: string; master_id: number; patient_id: number; total_cost: number; duration: number }
