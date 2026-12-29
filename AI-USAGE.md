AI Usage and My Contribution

I used three AI tools during the development of the BDM Field Visit App: ChatGPT, Claude, and Google Antigravity. However, I was actively involved in planning, decision-making, implementation, testing, and improving the application.

1. ChatGPT – Understanding the Problem
I used ChatGPT to understand the problem statement, identify the main requirements, and decide what features were needed in the application.

2. Claude – Planning and Technical Guidance
I used Claude to review the four CSV files, identify data issues, prepare development prompts, design outlet-based checklists, and understand technical concepts such as NFC, Supabase, deployment, and testing.

3. Google Antigravity – Development Support
I used Antigravity to implement the features based on my requirements and instructions. I reviewed the generated code, tested the application, identified issues, and requested changes whenever the output did not match my expectations.

4. My Major Contributions

My main responsibilities included:
- Deciding the application's features and overall workflow.
- Reviewing the datasets and deciding how data should be handled.
- Providing instructions and refining development prompts.
- Setting up Supabase, configuring environment variables, and creating login accounts.
- Testing the application and checking whether each feature worked correctly.
- Identifying logical errors and deciding the required changes.
- Managing deployment and verifying the final application.

5. Problems I Identified and Resolved

During testing, I identified several issues and guided their solutions:

| Problem identified | My decision and solution |
|---|---|
| Login pages were created without login accounts. | Arranged an account setup script and configured the accounts manually. |
| Outstanding balances could not be saved. | Executed the required SQL migration in Supabase. |
| No option to enter outstanding amounts manually. | Requested and implemented manual amount entry instead of CSV upload. |
| Collection figures were confusing. | Investigated the calculation and identified the difference between test balances and actual payment records. |
| Duplicate order questions appeared. | Removed the duplicate and improved the checklist. |
| Follow-up questions made the checklist too long. | Restricted the main checklist to five questions and moved follow-ups separately. |
| Completed company actions had no closure option. | Requested a Done button to track completed actions. |

6. What I Learned and Current Limitations

This project taught me that using AI does not remove the need for technical understanding and testing. I had to evaluate the output, identify mistakes, make decisions, and guide improvements.

Currently, NFC visits are simulated and have not been tested with real NFC tags. The checklists also need confirmation from actual BDMs.

Overall, I used AI to support development, but the project requirements, technical decisions, testing, problem identification, and final improvements were driven by my involvement.
