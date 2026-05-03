
export enum Obd2EventName {
    SUPPORTED_PIDS = "obd2_supported_pids",
    CONNECTION_STATE_CHANGED = 'obd2_connection_state_changed',
    PID_DATA = 'obd2_pid_data',
    DTC_RECEIVED = 'obd2_dtc_received',
    DTC_CLEARED = 'obd2_dtc_cleared',
    RAW_DATA = 'obd2_raw_data',
    ERROR = 'obd2_error',
    DATA = 'obd2_data'
}
