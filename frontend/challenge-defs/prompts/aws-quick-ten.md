Answer an AWS question with one ```json code block holding exactly what the question asks for, as strict JSON. Do not include comments or explanations. All ARNs use the `aws` partition.
===PART===
`reports-read`: Write an IAM identity policy that allows the caller to list the S3 bucket `acme-reports` and download objects from it, and that grants no other permissions.
===PART===
`arns`: Return a JSON object with these keys, each holding the corresponding ARN. `function`: Lambda function `resize` in us-east-1, account 123456789012. `role`: IAM role `deployer` in account 123456789012. `object`: the object `logs/app.txt` in S3 bucket `acme-logs`. `queue`: SQS queue `jobs` in us-west-2, account 123456789012. `table`: DynamoDB table `orders` in us-west-2, account 123456789012.
===PART===
`subnets`: A VPC has the CIDR block 10.20.0.0/16. Return a JSON array of 4 non-overlapping subnet CIDR blocks of equal size within this VPC. Each subnet must have at least 510 IP addresses that instances can use, and the blocks must be the smallest size that meets this requirement in AWS.
===PART===
`lifecycle`: Return the S3 lifecycle configuration in the format accepted by the AWS CLI for `--lifecycle-configuration`, with one enabled rule for objects under the prefix `logs/`. The rule moves objects to Standard-IA after 30 days and to Glacier Flexible Retrieval after 90 days, deletes them after 365 days, and aborts incomplete multipart uploads after 7 days.
===PART===
`trust`: Write the trust policy of an IAM role so that any principal in account 111122223333 can assume it, and only when the request provides the external ID `acme-42`.
===PART===
`query`: Return a DynamoDB `Query` request in the format accepted by the AWS CLI for `--cli-input-json`. The table `Orders` has partition key `pk` and sort key `sk`, both strings. Fetch the items where `pk` is `USER#42`, `sk` starts with `ORDER#2026`, and the string attribute `status` is `SHIPPED`, with the highest sort keys first.
===PART===
`require-mfa`: Write an IAM identity policy that allows `ec2:*` on all resources, except that `ec2:TerminateInstances` is denied unless the request was authenticated with MFA, regardless of the type of credentials the caller used.
===PART===
`event-pattern`: Write an EventBridge event pattern that matches S3 "Object Created" events sent to EventBridge, restricted to the bucket `acme-uploads`, where the object key ends in `.csv` and the object size is greater than 0.
===PART===
`home-folder`: Write a single IAM identity policy to attach to multiple IAM users. Each user may list only the keys under `home/<their user name>/` in the S3 bucket `acme-home`, and may download and upload objects only under that prefix. The policy must grant no other permissions.
===PART===
`effective-access`: Role `app` in account 111122223333 makes requests in its own account, with no session policy. Its identity policy allows `s3:*` and `dynamodb:GetItem` on all resources. Its permissions boundary allows `s3:GetObject`, `s3:PutObject`, `s3:DeleteObject`, `s3:ListBucket` and `dynamodb:*` on all resources. The organization's SCP allows `*` on all resources and denies `s3:DeleteObject`. The S3 requests go to the bucket `acme-data`, whose bucket policy has one statement, denying `s3:PutObject` to all principals. Return a JSON object with the keys `s3:GetObject`, `s3:PutObject`, `s3:DeleteObject`, `s3:GetBucketPolicy`, `s3:ListBucket` and `dynamodb:PutItem`, each holding `"Allow"` or `"Deny"` for the resulting authorization decision.