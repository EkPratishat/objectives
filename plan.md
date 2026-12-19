Idea: A page/website that allow user to add their goal for 2027 and save them on server that only user can see them, not even admin of this page.

First Page: Purpose, with a button to start Adding Objective for 2027.
    - A standard corporate practise.
    - Why personal goal, same as new year resolutions, but measurable not abstract. We all take kind of resolutions each year but can't stick to them, such as going to Gym, or making a habit of fixing your sleeping schedule, which is kind of a goals that we should plan but are not measurable. Why do you want to go to gym? For reducing weight, increasing muscle mass, increasing HDL / good Cholestrol; then they becomes measurable gaol that by end of the year your target is achieving this and not just going to gym. 
    - track them over time, quarterly, half yearly. rate/review them at the end of the year. 
- Workflow:
    - Ask User to add first name, last name, email id to get reminder to check objectives.
    - Ask a user to add a hint question: and use it answer to make a encryption key. Importance of using easy question that you can remember till end of the year and nobody else can guess it.
    - On objective page:
        - How to set objective goals. Divide Personal goal, professional goal, financial goals, and other goals to make it separate and easily measurable.
        - Default space for adding first objective: Simple idea: Add that something can be measurable. Rate it from 0 to 100 after 6 month, or edit it if priority changes. that way you can keep track of how life changes.
        - At the end of the year 2027, rate again to check how did you fulfilled what you planned in beginning of the year or how does the life have changed.  
        - At last, add optional "Letter to your self in 2027" that user can refer only at the end of the year.
        - User can use the same link till 31st december to save/edit their goals as most of the time they may get some better idea later.
- Technical:
    - Website deployment on rpi.
    - All form entry needs to be encrypted, except names and email id.
    - Save them in database table (which kind of database?) stored in rpi itself.