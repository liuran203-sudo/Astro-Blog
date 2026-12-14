// 书房访问密钥的 SHA-256 值。改密钥时把新密钥的哈希换到这里即可。
// PowerShell 生成方式：
// $k='新密钥'; [BitConverter]::ToString([Security.Cryptography.SHA256]::Create().ComputeHash([Text.Encoding]::UTF8.GetBytes($k))).Replace('-','').ToLower()
export const READER_KEY_HASH = 'f6c7bd85055418f958e1f387e519450ddb4261a92aca41915140d4421c989702';

// 解锁标记只存在当前浏览器会话，关掉标签页即失效。
export const READER_PASS_KEY = 'lr-reader-pass';
