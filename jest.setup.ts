// Licensed to the Apache Software Foundation (ASF) under one
// or more contributor license agreements.  See the NOTICE file
// distributed with this work for additional information
// regarding copyright ownership.  The ASF licenses this file
// to you under the Apache License, Version 2.0 (the
// "License"); you may not use this file except in compliance
// with the License.  You may obtain a copy of the License at
//
//   http://www.apache.org/licenses/LICENSE-2.0

/**
 * Jest 測試環境的必填環境變數預設值。
 * src/config.ts 在 import 時即驗證環境變數，測試不應依賴本機 .env 或 CI 設定。
 * 已有值時不覆寫。
 */
process.env.SUPERSET_URL ??= 'http://superset.test';
process.env.SUPERSET_USERNAME ??= 'test-user';
process.env.SUPERSET_PASSWORD ??= 'test-password';
