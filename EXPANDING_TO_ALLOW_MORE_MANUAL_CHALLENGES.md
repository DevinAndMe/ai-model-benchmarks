we created this AI benchmark website where I can run coding (and other) challenges and     
  post the result. See HANDOFF.md and code.  Now here's the problem.... a lot of my           
  benchmarks will be too complex to condense into a single prompt and then run via            
  OpenRouter. A lot of benchmarks will be me recording manual work that I perform with the    
  help of LLMs (more "real life" type of tasks), creating videos by recording the session,    
  then adding them to the benchmarks here. I thought we had started on me being able to       
  manually add things such as videos as results? Anyway, we need to enable that workflow.     
  "Create Challenge" and instead of a Prompt, I will enter a detailed description of what     
  the test entailed; and then either upload a series of screenshots and/or a very brief .mp4  
  clip (s3 hosted), *or* a youtube video with start/end timestamps, that the user should be   
  able to play (via  a react video player, but also pop out the full YouTube video view) to   
  see my recording of working with the model on the challenge. - I don't see this kind of     
  requirement supported well. For example, when I click "New Challenge", I would not          
  necessarily have a "Prompt Template".  Instead, I would probably want to describe in        
  English language "Goal" ... what does it mean for a model to perform well on the            
  challenge? And when I go to an existing challenge such as                                   
  http://localhost:3000/benchmarks/coding/challenges/todo-app-react , I only see a way to     
  "Run Challenge" automatically.  I should be able to manually add results. Maybe we need     
  checkboxes per challenge... if they are "fully automatic" "fully manual" or "both" that     
  determine if this is one  of the simple challenges that we only run via OpenRouter or if    
  it's allowed or even required to manually upload result evidence (screenshots, youtube      
  video, text, etc.).  If a challenge is configured as "fully manual", it shouldn't even      
  prompt to run it on Openrouter, as we will always need to record a video going through a    
  multi-step process instead. ... Sometimes I might want to publish  one of the past LLM      
  conversations as a result of a challenge. Such as, ChatGPT conversations I had a month      
  ago. So I should be able to enter the date. We also need to capture if I used the API       
  (per-token payment)  or a subscription. ... I want my benchmarks to stand out from others   
  by not being rote cookie-cutter challenges, but using LLM to perform complex tasks. Even    
  just describing the goal of a test might be too complex to condense into one description    
  field; we should allow screenshots and (probably most often used) links to YouTube videos   
  (again, start and end timestamps) where I explain the challenge.  The goal would be to      
  create a youtube video where I describe the challenge; then work with different models to   
  see what they come up with; then determine the start/end timestamps so users who browse     
  the website can quickly "hone in" on the applicable spots in the videos. The videos will    
  promote my benchmark website, and the benchmark website will promote clicks onto my         
  videos.   